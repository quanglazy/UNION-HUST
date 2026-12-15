/**
 * Nhóm route hồ sơ: /api/profile/*
 * hoàn thiện hồ sơ lần đầu (onboarding) và sửa hồ sơ (chỉ chủ tài khoản).
 * Mã xử lý được chuyển NGUYÊN VẸN từ server/createApp.ts (B1-T5); hợp đồng: docs/API_CONTRACT.md.
 */
import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import {
  DEFAULT_AVATAR,
  HUST_COHORTS,
  HUST_SCHOOLS,
  sanitizeCourses,
  sanitizeInterests,
  sanitizePurposes,
  validateAvatar,
} from '../lib/profileRules.ts';
import { toPublicAccount } from '../lib/publicAccount.ts';
import { verifyMutationCsrf } from '../middleware/csrf.ts';
import type { MediaStore } from '../media/mediaStore.ts';
import type { RouteDeps } from './deps.ts';

/** B3.2: ảnh đại diện đã lưu ở bảng user_photos (địa chỉ /api/photos/:id). */
const PHOTO_AVATAR_REGEX = /^\/api\/photos\/([A-Za-z0-9-]{1,100})$/;

export function createProfileRouter({ store, sessions }: RouteDeps, media: MediaStore | null = null): Router {
  const router = express.Router();

  // Protected: Complete onboarding profile (requires all mandatory fields + at least 3 interests)
  router.post(
    '/api/profile/complete',
    verifyMutationCsrf,
    async (req, res, next) => {
      try {
        const auth = await sessions.getAuthenticatedSession(req);
        if (!auth) {
          res.status(401).json({
            error: 'Bạn cần đăng nhập trước khi hoàn thiện hồ sơ cá nhân.',
          });
          return;
        }

        const fullName =
          typeof req.body?.fullName === 'string'
            ? req.body.fullName.trim()
            : '';
        const cohort =
          typeof req.body?.cohort === 'string' ? req.body.cohort.trim() : '';
        const faculty =
          typeof req.body?.faculty === 'string' ? req.body.faculty.trim() : '';
        const courses = sanitizeCourses(req.body?.courses);
        const interests = sanitizeInterests(req.body?.interests);
        const purposes = sanitizePurposes(req.body?.purposes);
        const bio =
          typeof req.body?.bio === 'string' ? req.body.bio.trim() : '';
        const avatar = validateAvatar(req.body?.avatar);

        if (fullName.length < 2 || fullName.length > 80) {
          res.status(400).json({
            error: 'Họ và tên cần từ 2 đến 80 ký tự.',
            field: 'fullName',
          });
          return;
        }
        if (!avatar) {
          res.status(400).json({
            error: 'Vui lòng chọn hoặc tải lên ảnh đại diện hợp lệ (PNG, JPG, WebP).',
            field: 'avatar',
          });
          return;
        }
        if (!HUST_COHORTS.has(cohort)) {
          res.status(400).json({
            error: 'Vui lòng chọn khóa học hợp lệ tại HUST.',
            field: 'cohort',
          });
          return;
        }
        if (!HUST_SCHOOLS.has(faculty)) {
          res.status(400).json({
            error: 'Vui lòng chọn Trường / Khoa / Viện trực thuộc HUST.',
            field: 'faculty',
          });
          return;
        }
        if (courses.length === 0) {
          res.status(400).json({
            error: 'Vui lòng chọn hoặc thêm ít nhất 1 môn học / lớp học hiện tại.',
            field: 'courses',
          });
          return;
        }
        if (bio.length < 10 || bio.length > 280) {
          res.status(400).json({
            error: 'Giới thiệu bản thân cần từ 10 đến 280 ký tự.',
            field: 'bio',
          });
          return;
        }
        if (purposes.length === 0) {
          res.status(400).json({
            error: 'Vui lòng chọn ít nhất 1 mục đích kết bạn.',
            field: 'purposes',
          });
          return;
        }
        if (interests.length < 3) {
          res.status(400).json({
            error: 'Vui lòng chọn ít nhất 3 sở thích.',
            field: 'interests',
          });
          return;
        }

        const updated = await store.updateUserProfile(auth.user.id, {
          fullName,
          cohort,
          faculty,
          courses,
          interests,
          bio,
          purposes,
          avatar,
          markCompleted: true,
        });

        res.json({
          user: updated ? toPublicAccount(updated) : toPublicAccount(auth.user),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Protected: Update existing profile (strict ownership check)
  const handleProfilePatch = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    try {
      const auth = await sessions.getAuthenticatedSession(req);
      if (!auth) {
        res.status(401).json({ error: 'Vui lòng đăng nhập để cập nhật hồ sơ.' });
        return;
      }

      const targetId = req.params.userId;
      if (targetId && targetId !== 'me' && targetId !== auth.user.id) {
        res.status(403).json({
          error: 'Bạn không có quyền chỉnh sửa hồ sơ của tài khoản khác.',
        });
        return;
      }

      const user = auth.user;
      const fullName =
        typeof req.body?.fullName === 'string'
          ? req.body.fullName.trim()
          : user.profile.fullName;
      const cohort =
        typeof req.body?.cohort === 'string' &&
        HUST_COHORTS.has(req.body.cohort.trim())
          ? req.body.cohort.trim()
          : user.profile.cohort;
      const faculty =
        typeof req.body?.faculty === 'string' &&
        HUST_SCHOOLS.has(req.body.faculty.trim())
          ? req.body.faculty.trim()
          : user.profile.faculty;
      const courses =
        req.body?.courses !== undefined
          ? sanitizeCourses(req.body.courses)
          : user.profile.courses;
      const interests =
        req.body?.interests !== undefined
          ? sanitizeInterests(req.body.interests)
          : user.profile.interests;
      const bio =
        typeof req.body?.bio === 'string'
          ? req.body.bio.trim().slice(0, 280)
          : user.profile.bio;
      const purposes =
        req.body?.purposes !== undefined
          ? sanitizePurposes(req.body.purposes)
          : user.profile.purposes;
      let avatar =
        req.body?.avatar !== undefined
          ? validateAvatar(req.body.avatar)
          : user.profile.avatar || DEFAULT_AVATAR;
      // B3.2: giữ nguyên ảnh đang dùng, hoặc chọn ảnh đại diện vừa tải lên (phải thuộc chính tài khoản này).
      if (!avatar && typeof req.body?.avatar === 'string') {
        const m = PHOTO_AVATAR_REGEX.exec(req.body.avatar.trim());
        if (m && (req.body.avatar.trim() === user.profile.avatar || (media && (await media.ownsAvatarPhoto(user.id, m[1]))))) {
          avatar = req.body.avatar.trim();
        }
      }

      if (fullName.length < 2 || fullName.length > 80) {
        res.status(400).json({ error: 'Họ và tên cần từ 2 đến 80 ký tự.' });
        return;
      }
      if (!avatar) {
        res.status(400).json({ error: 'Ảnh đại diện không hợp lệ.' });
        return;
      }
      if (interests.length < 3) {
        res.status(400).json({ error: 'Vui lòng chọn ít nhất 3 sở thích.' });
        return;
      }
      if (bio.length < 10) {
        res
          .status(400)
          .json({ error: 'Giới thiệu bản thân cần tối thiểu 10 ký tự.' });
        return;
      }

      const updated = await store.updateUserProfile(user.id, {
        fullName,
        cohort,
        faculty,
        courses: courses.length > 0 ? courses : user.profile.courses,
        interests,
        bio,
        purposes: purposes.length > 0 ? purposes : user.profile.purposes,
        avatar,
      });

      res.json({
        user: updated ? toPublicAccount(updated) : toPublicAccount(user),
      });
    } catch (err) {
      next(err);
    }
  };

  router.patch('/api/profile', verifyMutationCsrf, handleProfilePatch);
  router.patch('/api/profile/:userId', verifyMutationCsrf, handleProfilePatch);

  return router;
}
