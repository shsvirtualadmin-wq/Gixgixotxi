import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

export interface PageMetaProps {
  title: string;
  description: string;
  ogImage?: string;
  canonicalPath?: string;
  canonical?: string;
  noindex?: boolean;
  ogType?: 'website' | 'article' | 'profile';
  jsonLd?: Record<string, unknown> | Array<Record<string, unknown>>;
}

const DEFAULT_OG_IMAGE_URL = 'https://boardly.cfd/og/boardly-default.jpg';

function resolveSafeOgImageUrl(raw?: string): string {
  const val = String(raw || '').trim();
  if (!val) return DEFAULT_OG_IMAGE_URL;
  if (val.startsWith('/og/')) return `https://boardly.cfd${val}`;
  try {
    const parsed = new URL(val);
    if (parsed.protocol !== 'https:') return DEFAULT_OG_IMAGE_URL;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return DEFAULT_OG_IMAGE_URL;
    }
    if (parsed.pathname.startsWith('/api/')) return DEFAULT_OG_IMAGE_URL;
    if (/\.svg(\?|$)/i.test(parsed.pathname)) return DEFAULT_OG_IMAGE_URL;
    return parsed.toString();
  } catch {
    return DEFAULT_OG_IMAGE_URL;
  }
}

export function PageMeta({
  title,
  description,
  ogImage = '/og/boardly-default.jpg',
  canonicalPath,
  canonical: directCanonical,
  noindex = false,
  ogType = 'website',
  jsonLd,
}: PageMetaProps) {
  const location = useLocation();

  useEffect(() => {
    // 1. Page Title
    const fullTitle = title.includes('Boardly') ? title : `${title} — Boardly`;
    document.title = fullTitle;

    // Helper for standard meta tags
    const setMetaTag = (name: string, content: string) => {
      let el = document.querySelector(`meta[name="${name}"]`);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute('name', name);
        document.head.appendChild(el);
      }
      el.setAttribute('content', content);
    };

    // 2. Meta description & robots
    setMetaTag('description', description);
    setMetaTag(
      'robots',
      noindex
        ? 'noindex, follow'
        : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
    );

    // 3. Canonical URL (strip query/hash/trailing slash, enforce single canonical tag)
    const normalizedDirect = directCanonical ? directCanonical.replace(/^https?:\/\/[^/]+/, '') : null;
    const rawPath = (normalizedDirect || canonicalPath || location.pathname)
      .split('#')[0]
      .split('?')[0];
    const cleanPath = rawPath.replace(/\/+$/, '') || '/';
    const canonicalHref = `https://boardly.cfd${cleanPath}`;
    const existingCanonicals = Array.from(document.querySelectorAll('link[rel="canonical"]'));
    let canonical = existingCanonicals[0] || null;
    for (let i = 1; i < existingCanonicals.length; i += 1) {
      existingCanonicals[i].remove();
    }
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.setAttribute('rel', 'canonical');
      document.head.appendChild(canonical);
    }
    canonical.setAttribute('href', canonicalHref);

    // 4. Open Graph Tags
    const setOgMeta = (property: string, content: string) => {
      let el = document.querySelector(`meta[property="${property}"]`);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute('property', property);
        document.head.appendChild(el);
      }
      el.setAttribute('content', content);
    };

    const fullImageUrl = resolveSafeOgImageUrl(ogImage);
    setOgMeta('og:title', fullTitle);
    setOgMeta('og:description', description);
    setOgMeta('og:url', canonicalHref);
    setOgMeta('og:image', fullImageUrl);
    setOgMeta('og:image:width', '1200');
    setOgMeta('og:image:height', '630');
    setOgMeta('og:site_name', 'Boardly');
    setOgMeta('og:type', ogType);

    // 5. Twitter Card Tags
    setMetaTag('twitter:card', 'summary_large_image');
    setMetaTag('twitter:title', fullTitle);
    setMetaTag('twitter:description', description);
    setMetaTag('twitter:image', fullImageUrl);

    // 6. Structured Data (JSON-LD)
    const scriptId = 'boardly-page-jsonld';
    let scriptEl = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (jsonLd) {
      if (!scriptEl) {
        scriptEl = document.createElement('script');
        scriptEl.id = scriptId;
        scriptEl.type = 'application/ld+json';
        document.head.appendChild(scriptEl);
      }
      scriptEl.textContent = JSON.stringify(jsonLd);
    } else if (scriptEl) {
      scriptEl.remove();
    }
  }, [title, description, ogImage, canonicalPath, directCanonical, noindex, ogType, jsonLd, location.pathname]);

  return null;
}

export default PageMeta;

