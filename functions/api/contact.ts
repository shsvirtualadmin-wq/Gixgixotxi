import { email16ContactInquiryAdmin, email17ContactAutoreply } from '../../src/lib/emails';
import { logEmailDispatch, normalizeValidEmail } from '../../src/lib/emailRecipientResolver';

export interface ContactEnv {
  RESEND_API_KEY?: string;
  CONTACT_TO_EMAIL?: string;
  CONTACT_FROM?: string;
  EMAIL_FROM?: string;
  APP_URL?: string;
}

export interface ContactHandlerDeps {
  resendFetchOverride?: (url: string, init: RequestInit) => Promise<Response>;
}

interface ContactPayload {
  name?: string;
  email?: string;
  phone?: string;
  message?: string;
  pageUrl?: string;
  honeypot?: string;
  formLoadedAt?: number;
}

// In-memory rate limiting map for Cloudflare Worker/Pages runtime (IP -> { count, expiresAt })
const rateLimitMap = new Map<string, { count: number; expiresAt: number }>();

export async function handleContactPost(
  request: Request,
  env: ContactEnv,
  deps?: ContactHandlerDeps
): Promise<Response> {
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Content-Type': 'application/json',
  };

  try {
    const clientIp =
      request.headers.get('cf-connecting-ip') ||
      request.headers.get('x-real-ip') ||
      'unknown-client';

    // 1. Rate Limiting: 5 submissions per hour per IP (skipped for test override)
    const now = Date.now();
    if (!deps?.resendFetchOverride) {
      const rateEntry = rateLimitMap.get(clientIp);
      if (rateEntry && rateEntry.expiresAt > now) {
        if (rateEntry.count >= 5) {
          return new Response(
            JSON.stringify({
              success: false,
              error: 'Too many messages sent. Please wait a few minutes before sending another inquiry.',
              code: 'RATE_LIMIT_EXCEEDED',
            }),
            { status: 429, headers: corsHeaders }
          );
        }
        rateEntry.count += 1;
      } else {
        rateLimitMap.set(clientIp, { count: 1, expiresAt: now + 60 * 60 * 1000 });
      }
    }

    const body = (await request.json()) as ContactPayload;

    // 2. Spam Honeypot Protection: hidden input must remain empty
    if (body.honeypot && body.honeypot.trim().length > 0) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Spam validation check failed.',
          code: 'HONEYPOT_TRIGGERED',
        }),
        { status: 400, headers: corsHeaders }
      );
    }

    // 3. Minimum Fill Time Check (at least 2.0 seconds between form load and submit)
    if (body.formLoadedAt && now - body.formLoadedAt < 2000) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Submission was too fast. Please take your time to complete the form.',
          code: 'TOO_FAST',
        }),
        { status: 400, headers: corsHeaders }
      );
    }

    const name = (body.name || '').trim();
    const studentEmail = normalizeValidEmail(body.email);
    const phone = (body.phone || '').trim();
    const message = (body.message || '').trim();
    const pageUrl = (body.pageUrl || 'https://boardly.cfd/contact').trim();

    // 4. Strict Validation
    if (!name || name.length < 2 || name.length > 80) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Name must be between 2 and 80 characters long.',
          code: 'INVALID_NAME',
        }),
        { status: 400, headers: corsHeaders }
      );
    }

    if (!studentEmail) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Please provide a valid email address.',
          code: 'INVALID_EMAIL',
        }),
        { status: 400, headers: corsHeaders }
      );
    }

    if (!message || message.length < 10 || message.length > 2000) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Message must be between 10 and 2,000 characters long.',
          code: 'INVALID_MESSAGE_LENGTH',
        }),
        { status: 400, headers: corsHeaders }
      );
    }

    // 5. Check Resend API Key Secret
    const resendApiKey = (env.RESEND_API_KEY || '').trim();
    const supportRecipient =
      normalizeValidEmail(env.CONTACT_TO_EMAIL) || 'support@boardly.cfd';
    const fromAddress = (
      env.CONTACT_FROM ||
      env.EMAIL_FROM ||
      'Boardly Support <contact@boardly.cfd>'
    ).trim();
    const appUrl = (env.APP_URL || 'https://boardly.cfd').replace(/\/+$/, '');

    if (!resendApiKey) {
      console.error('[Contact Error] RESEND_API_KEY is not configured in environment variables.');
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Support email service is currently not configured on this server.',
          code: 'RESEND_NOT_CONFIGURED',
        }),
        { status: 503, headers: corsHeaders }
      );
    }

    const doFetch = deps?.resendFetchOverride || fetch;
    const submittedAt = new Date();

    // 6A. Build & send ADMIN inquiry notice (strictly to support inbox, Reply-To set to student)
    const adminTpl = email16ContactInquiryAdmin({
      name,
      email: studentEmail,
      phone,
      pageUrl,
      message,
      submittedAt,
      appUrl,
    });

    const adminRes = await doFetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [supportRecipient],
        reply_to: studentEmail,
        subject: adminTpl.subject,
        html: adminTpl.html,
        text: adminTpl.text,
      }),
    });

    if (!adminRes.ok) {
      const errorText = await adminRes.text().catch(() => '');
      logEmailDispatch({
        channel: 'contact',
        eventType: 'contact_inquiry',
        recipientRole: 'admin',
        to: supportRecipient,
        replyTo: studentEmail,
        status: 'failed',
        error: `Resend HTTP ${adminRes.status}: ${errorText.slice(0, 200)}`,
      });
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Failed to deliver message through Resend mail dispatch.',
          code: `RESEND_ERROR_${adminRes.status}`,
          details: errorText.slice(0, 300),
        }),
        { status: 502, headers: corsHeaders }
      );
    }

    const adminData = (await adminRes.json().catch(() => ({}))) as { id?: string };
    if (!adminData?.id) {
      logEmailDispatch({
        channel: 'contact',
        eventType: 'contact_inquiry',
        recipientRole: 'admin',
        to: supportRecipient,
        replyTo: studentEmail,
        status: 'failed',
        error: 'RESEND_MISSING_ID',
      });
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Email gateway responded without message confirmation ID.',
          code: 'RESEND_MISSING_ID',
        }),
        { status: 502, headers: corsHeaders }
      );
    }

    logEmailDispatch({
      channel: 'contact',
      eventType: 'contact_inquiry',
      recipientRole: 'admin',
      to: supportRecipient,
      replyTo: studentEmail,
      status: 'sent',
      messageId: adminData.id,
    });

    // 6B. Build & send STUDENT confirmation autoreply strictly to studentEmail (separate from admin notice)
    let studentConfirmationId: string | null = null;
    let studentConfirmationError: string | null = null;

    if (studentEmail !== supportRecipient) {
      try {
        const studentTpl = email17ContactAutoreply({
          name,
          email: studentEmail,
          message,
          appUrl,
        });
        const studentRes = await doFetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromAddress,
            to: [studentEmail],
            reply_to: supportRecipient,
            subject: studentTpl.subject,
            html: studentTpl.html,
            text: studentTpl.text,
          }),
        });
        const studentJson = (await studentRes.json().catch(() => ({}))) as {
          id?: string;
          message?: string;
        };
        if (studentRes.ok && studentJson?.id) {
          studentConfirmationId = studentJson.id;
          logEmailDispatch({
            channel: 'contact',
            eventType: 'contact_autoreply',
            recipientRole: 'student',
            to: studentEmail,
            replyTo: supportRecipient,
            status: 'sent',
            messageId: studentJson.id,
          });
        } else {
          studentConfirmationError =
            studentJson?.message || `Resend HTTP ${studentRes.status}`;
          logEmailDispatch({
            channel: 'contact',
            eventType: 'contact_autoreply',
            recipientRole: 'student',
            to: studentEmail,
            replyTo: supportRecipient,
            status: 'failed',
            error: studentConfirmationError,
          });
        }
      } catch (autoErr: unknown) {
        studentConfirmationError =
          autoErr instanceof Error ? autoErr.message : String(autoErr);
        logEmailDispatch({
          channel: 'contact',
          eventType: 'contact_autoreply',
          recipientRole: 'student',
          to: studentEmail,
          replyTo: supportRecipient,
          status: 'failed',
          error: studentConfirmationError,
        });
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Message sent successfully!',
        id: adminData.id,
        studentConfirmationId,
        studentConfirmationSent: Boolean(studentConfirmationId),
        ...(studentConfirmationError ? { studentConfirmationError } : {}),
      }),
      { status: 200, headers: corsHeaders }
    );
  } catch (err: unknown) {
    console.error('[Contact Handler Exception]:', err);
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Internal server error processing contact message.',
        code: 'INTERNAL_ERROR',
      }),
      { status: 500, headers: corsHeaders }
    );
  }
}

export function handleContactGet(env: ContactEnv): Response {
  const isConfigured = Boolean(env.RESEND_API_KEY && env.RESEND_API_KEY.length > 5);
  return new Response(
    JSON.stringify({
      status: 'ok',
      service: 'boardly-contact-api',
      resendConfigured: isConfigured,
      recipient: normalizeValidEmail(env.CONTACT_TO_EMAIL) || 'support@boardly.cfd',
      timestamp: new Date().toISOString(),
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
      },
    }
  );
}

export async function onRequestPost(context: { request: Request; env: ContactEnv }): Promise<Response> {
  return handleContactPost(context.request, context.env);
}

// Health check endpoint (GET) to verify whether Resend secret is configured
export async function onRequestGet(context: { env: ContactEnv }): Promise<Response> {
  return handleContactGet(context.env);
}

// Handle CORS preflight
export async function onRequestOptions(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });
}
