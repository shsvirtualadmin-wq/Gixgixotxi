import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  normalizeFrameId,
  resolveCanonicalAvatarValue,
  resolveEquippedAvatarId,
  resolveSafeAvatarUrl,
  serializeAuthorFieldsForContent,
  serializePublicUserAuthor,
} from '../lib/userAvatarSerializer';
import { rowToCommonsPost } from '../../cloudflare/worker';

const ROOT = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('Commons & Global Avatar Consistency', () => {
  it('feed post serializer includes equipped Locker avatar, uploaded avatar_url, and frame', () => {
    const liveMap = new Map([
      [
        'uid_plus_user',
        {
          uid: 'uid_plus_user',
          username: 'sara_fsc',
          displayName: 'Sara Ahmed',
          avatar: 'pfp_pixel_pop_arcade',
          frame: 'frame-topper-burst',
          role: 'student',
          customRole: null,
        },
      ],
    ]);

    const post = rowToCommonsPost(
      {
        id: 'post_1',
        type: 'notes',
        title: 'Physics Chapter 2',
        description: 'Vectors notes',
        subject: 'Physics',
        tags_json: '[]',
        files_json: '[]',
        is_anonymous: 0,
        author_uid: 'uid_plus_user',
        author_name: 'Sara Ahmed',
        author_avatar: '/api/r2/avatars/uid_plus_user/photo.webp',
        author_equipped_avatar: 'pfp_pixel_pop_arcade',
        author_frame: 'frame-topper-burst',
        created_at: Date.now(),
      },
      liveMap
    );

    assert.equal(post.authorUid, 'uid_plus_user');
    assert.equal(post.authorEquippedAvatar, 'pfp_pixel_pop_arcade');
    assert.equal(post.authorAvatar, 'pfp_pixel_pop_arcade');
    assert.equal(post.authorAvatarUrl, '/api/r2/avatars/uid_plus_user/photo.webp');
    assert.equal(post.avatar_url, '/api/r2/avatars/uid_plus_user/photo.webp');
    assert.equal(post.authorFrame, 'frame-topper-burst');
    assert.equal(post.author.uid, 'uid_plus_user');
    assert.equal(post.author.displayName, 'Sara Ahmed');
    assert.equal(post.author.equippedAvatar, 'pfp_pixel_pop_arcade');
    assert.equal(post.author.avatar_url, '/api/r2/avatars/uid_plus_user/photo.webp');
    assert.equal(post.author.frame, 'frame-topper-burst');
  });

  it('preserves free system dot-matrix avatars, uploaded non-Google avatar URLs, and normalizes frame whitespace', () => {
    assert.equal(resolveEquippedAvatarId('skull-01'), 'skull-01');
    assert.equal(resolveCanonicalAvatarValue('robot-02'), 'robot-02');
    assert.equal(
      resolveSafeAvatarUrl('/api/r2/avatars/u1/pfp.webp'),
      '/api/r2/avatars/u1/pfp.webp'
    );
    assert.equal(resolveSafeAvatarUrl('avatars/u1/pfp.webp'), '/api/r2/avatars/u1/pfp.webp');
    assert.equal(
      resolveSafeAvatarUrl('https://api.dicebear.com/7.x/Bottts/svg?seed=Amina'),
      'https://api.dicebear.com/7.x/Bottts/svg?seed=Amina'
    );

    const uploadedOnlyPost = rowToCommonsPost({
      id: 'post_2',
      title: 'Biology Notes',
      description: 'Cells overview',
      subject: 'Biology',
      tags_json: '[]',
      files_json: '[]',
      is_anonymous: 0,
      author_uid: 'bot_biology_amina',
      author_name: 'Amina Tariq',
      author_avatar: 'https://api.dicebear.com/7.x/Bottts/svg?seed=Amina',
      author_frame: 'frame- emerald',
      created_at: Date.now(),
    });

    assert.equal(
      uploadedOnlyPost.authorAvatar,
      'https://api.dicebear.com/7.x/Bottts/svg?seed=Amina'
    );
    assert.equal(
      uploadedOnlyPost.avatar_url,
      'https://api.dicebear.com/7.x/Bottts/svg?seed=Amina'
    );
    assert.equal(uploadedOnlyPost.authorFrame, 'frame-emerald');
  });

  it('blocks Google OAuth photo URLs and unsafe URI schemes', () => {
    assert.equal(
      resolveSafeAvatarUrl(
        'https://lh3.googleusercontent.com/a/ACg8ocKiYAcDyiIclLELE5jhZsiEpqkZc4r7yFMInj1SqCrPe8slyfE=s96-c'
      ),
      null
    );
    assert.equal(resolveSafeAvatarUrl('javascript:alert(1)'), null);
    assert.equal(normalizeFrameId('frame- emerald'), 'frame-emerald');
  });

  it('strictly hides author identity and avatar fields on anonymous posts and comments', () => {
    const anon = serializeAuthorFieldsForContent({
      isAnonymous: true,
      anonymousAlias: 'Anonymous Student',
      uid: 'secret_uid',
      displayName: 'Real Name',
      equippedAvatar: 'pfp_pixel_pop_arcade',
      avatarUrl: '/api/r2/avatars/secret_uid/pic.webp',
      frame: 'frame-topper-burst',
      plusBadge: 5,
    });

    assert.equal(anon.authorUid, null);
    assert.equal(anon.authorAvatar, null);
    assert.equal(anon.authorEquippedAvatar, null);
    assert.equal(anon.avatar_url, null);
    assert.equal(anon.authorFrame, null);
    assert.equal(anon.authorPlusBadge, null);
    assert.equal(anon.author.uid, null);
  });

  it('serializes comments & users with no picture cleanly for initial-letter fallback', () => {
    const withNoPic = serializePublicUserAuthor({
      uid: 'uid_no_pic',
      displayName: 'Zain Ali',
      avatar: null,
      equippedAvatar: null,
      avatarUrl: null,
      frame: null,
    });

    assert.equal(withNoPic.avatar, null);
    assert.equal(withNoPic.avatar_url, null);
    assert.equal(withNoPic.equippedAvatar, null);
    assert.equal(withNoPic.frame, null);

    const commentAuthor = serializeAuthorFieldsForContent({
      isAnonymous: false,
      uid: 'uid_commenter',
      displayName: 'Hina Fatima',
      equippedAvatar: 'pfp_topper_burst',
      avatarUrl: '/api/r2/avatars/uid_commenter/pic.webp',
      frame: 'frame-topper-burst',
    });

    assert.equal(commentAuthor.authorEquippedAvatar, 'pfp_topper_burst');
    assert.equal(commentAuthor.avatar_url, '/api/r2/avatars/uid_commenter/pic.webp');
    assert.equal(commentAuthor.authorFrame, 'frame-topper-burst');
  });

  it('prioritizes equipped Locker avatar over uploaded avatar_url in resolveCanonicalAvatarValue', () => {
    assert.equal(
      resolveCanonicalAvatarValue(
        'pfp_pixel_pop_arcade',
        '/api/r2/avatars/u1/custom.webp'
      ),
      'pfp_pixel_pop_arcade'
    );
    assert.equal(
      resolveCanonicalAvatarValue(null, '/api/r2/avatars/u1/custom.webp'),
      '/api/r2/avatars/u1/custom.webp'
    );
    assert.equal(
      resolveCanonicalAvatarValue(null, 'https://lh3.googleusercontent.com/a/foo=s96-c'),
      null
    );
  });

  it('every Commons V2 surface, Sidebar, AppHeader, and MessagesHomeView renders shared <UserAvatar />', () => {
    const requiredSurfaces = [
      'src/pages/commons/CommonsFeedPage.tsx',
      'src/components/commons/v2/CommonsComposerSheet.tsx',
      'src/components/commons/v2/CommonsPostCardV2.tsx',
      'src/components/commons/v2/CommonsPostViewModal.tsx',
      'src/components/commons/v2/CommonsStoriesRow.tsx',
      'src/components/commons/v2/CommonsSearchSheet.tsx',
      'src/components/dashboard/DashboardSidebar.tsx',
      'src/components/layout/AppHeader.tsx',
      'src/components/chat/v2/MessagesHomeView.tsx',
    ];

    for (const relPath of requiredSurfaces) {
      const source = readSrc(relPath);
      assert.ok(
        source.includes("from '@/components/ui/UserAvatar'"),
        `${relPath} must import shared UserAvatar`
      );
      assert.ok(source.includes('<UserAvatar'), `${relPath} must render <UserAvatar />`);
    }
  });

  it('BoardlyAvatar supports equipped avatar -> uploaded avatar_url -> initial-letter fallback and graceful onError handling', () => {
    const source = readSrc('src/components/ui/BoardlyAvatar.tsx');
    assert.ok(source.includes("type: 'store' | 'matrix' | 'image' | 'initial'"));
    assert.ok(source.includes('onError={() => setImgFailed(true)}'));
    assert.ok(source.includes('data-avatar-fallback="initial"'));
    assert.ok(source.includes('data-avatar-frame={resolvedFrame}'));
  });

  it('CommonsStoriesRow preserves authorUid, authorAvatar, authorAvatarUrl, authorEquippedAvatar, and authorFrame', () => {
    const source = readSrc('src/components/commons/v2/CommonsStoriesRow.tsx');
    assert.ok(source.includes('authorUid?: string | null;'));
    assert.ok(source.includes('authorAvatar?: string | null;'));
    assert.ok(source.includes('authorAvatarUrl?: string | null;'));
    assert.ok(source.includes('authorEquippedAvatar?: string | null;'));
    assert.ok(source.includes('authorFrame?: string | null;'));
  });
});
