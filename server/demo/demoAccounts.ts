/**
 * 10 tài khoản mẫu phục vụ trình diễn (domain riêng @demo.hust.edu.vn, khớp HUST_EMAIL_REGEX).
 * Dữ liệu hoàn toàn giả lập. Chỉ INSERT tài khoản mới (không UPDATE/DELETE); tài khoản đã có ⇒ bỏ qua.
 * Không tạo bài viết, tin nhắn, bạn bè; không gửi email; email_verified giữ FALSE.
 * Hàm seed nhận sẵn một kết nối pg; nơi gọi chịu trách nhiệm kiểm tra database đích (xem scripts/seed-demo-accounts.ts).
 */
import crypto from 'node:crypto';
import type pg from 'pg';
import { HUST_EMAIL_REGEX, hashPassword, validatePasswordStrength } from '../lib/credentials.ts';
import {
  HUST_COHORTS,
  HUST_SCHOOLS,
  sanitizeCourses,
  sanitizeInterests,
  sanitizePurposes,
  validateAvatar,
} from '../lib/profileRules.ts';

export const DEMO_EMAIL_DOMAIN = 'demo.hust.edu.vn';

export interface DemoAccountSpec {
  email: string;
  fullName: string;
  cohort: string;
  faculty: string;
  courses: string[];
  interests: string[];
  purposes: string[];
  bio: string;
  avatar: string;
}

const AV = [
  '/src/assets/images/avatar_minh_anh_1794933122152.jpg',
  '/src/assets/images/avatar_quang_huy_1794933122544.jpg',
  '/src/assets/images/avatar_duc_minh_1794933123806.jpg',
  '/src/assets/images/avatar_thao_linh_1794933124049.jpg',
];
const SCHOOL = {
  ict: 'Trường Công nghệ Thông tin & Truyền thông (SoICT)',
  eee: 'Trường Điện - Điện tử (SEEE)',
  sme: 'Trường Cơ khí (SME)',
  scls: 'Trường Hóa & Khoa học Sự sống (SCLS)',
  smse: 'Trường Vật liệu (SMSE)',
  sem: 'Trường Kinh tế (SEM)',
  fami: 'Khoa Toán - Tin (FAMI)',
  sofl: 'Khoa Ngoại ngữ (SOFL)',
};
const P = {
  chat: 'Tìm bạn trò chuyện',
  study: 'Học nhóm cùng tiến bộ',
  sport: 'Chơi thể thao cuối tuần',
  event: 'Đi workshop & sự kiện HUST',
  cafe: 'Khám phá quán cà phê quanh Bách khoa',
};

export const DEMO_ACCOUNTS: DemoAccountSpec[] = [
  { email: 'minhkhoi.nguyen@demo.hust.edu.vn', fullName: 'Nguyễn Minh Khôi', cohort: 'K68', faculty: SCHOOL.ict, courses: ['Cấu trúc dữ liệu và giải thuật', 'Lập trình hướng đối tượng'], interests: ['Lập trình', 'Game', 'Âm nhạc'], purposes: [P.study, P.chat], bio: 'Mình học CNTT năm ba, thích code và chơi game sau giờ học. Muốn tìm bạn học nhóm môn giải thuật.', avatar: AV[1] },
  { email: 'thuhang.tran@demo.hust.edu.vn', fullName: 'Trần Thu Hằng', cohort: 'K69', faculty: SCHOOL.sofl, courses: ['Tiếng Nhật N3', 'Biên phiên dịch cơ bản'], interests: ['Học tiếng Nhật', 'Anime', 'Đọc sách'], purposes: [P.chat, P.cafe], bio: 'Đang ôn N3 và mê anime. Rất thích tìm bạn luyện nói tiếng Nhật và đi cà phê quanh Bách khoa.', avatar: AV[3] },
  { email: 'ducanh.le@demo.hust.edu.vn', fullName: 'Lê Đức Anh', cohort: 'K67', faculty: SCHOOL.eee, courses: ['Mạch điện tử', 'Tín hiệu và hệ thống'], interests: ['Bóng đá', 'Cầu lông', 'Xem phim'], purposes: [P.sport, P.chat], bio: 'Sinh viên Điện - Điện tử, cuối tuần hay đá bóng ở sân trường. Ai muốn tham gia thì nhắn mình nhé.', avatar: AV[2] },
  { email: 'baochau.pham@demo.hust.edu.vn', fullName: 'Phạm Bảo Châu', cohort: 'K70', faculty: SCHOOL.sem, courses: ['Kinh tế vi mô', 'Nguyên lý marketing'], interests: ['Du lịch', 'Nhiếp ảnh', 'Âm nhạc'], purposes: [P.event, P.cafe], bio: 'Học Kinh tế, thích chụp ảnh và đi du lịch bụi. Hay tham gia các workshop kỹ năng của trường.', avatar: AV[0] },
  { email: 'giahuy.hoang@demo.hust.edu.vn', fullName: 'Hoàng Gia Huy', cohort: 'K66', faculty: SCHOOL.sme, courses: ['Cơ học kỹ thuật', 'Vẽ kỹ thuật CAD'], interests: ['Bóng đá', 'Game', 'Xem phim'], purposes: [P.sport, P.study], bio: 'Học Cơ khí năm tư, đang làm đồ án tốt nghiệp. Thích đá bóng và xem phim cuối tuần để xả stress.', avatar: AV[1] },
  { email: 'ngocmai.vu@demo.hust.edu.vn', fullName: 'Vũ Ngọc Mai', cohort: 'K69', faculty: SCHOOL.scls, courses: ['Hóa hữu cơ', 'Sinh học phân tử'], interests: ['Đọc sách', 'Nhiếp ảnh', 'Xem phim'], purposes: [P.chat, P.study], bio: 'Mình thích những buổi học nhóm yên tĩnh ở thư viện Tạ Quang Bửu và đọc sách khoa học đại chúng.', avatar: AV[3] },
  { email: 'tuananh.dang@demo.hust.edu.vn', fullName: 'Đặng Tuấn Anh', cohort: 'K68', faculty: SCHOOL.fami, courses: ['Giải tích 2', 'Xác suất thống kê'], interests: ['Lập trình', 'Cầu lông', 'Đọc sách'], purposes: [P.study, P.sport], bio: 'Học Toán - Tin, thích giải bài tập khó và chơi cầu lông vào tối thứ Sáu. Mong tìm bạn cùng chí hướng.', avatar: AV[2] },
  { email: 'phuongthao.bui@demo.hust.edu.vn', fullName: 'Bùi Phương Thảo', cohort: 'K70', faculty: SCHOOL.ict, courses: ['Nhập môn CNTT', 'Toán rời rạc'], interests: ['Anime', 'Âm nhạc', 'Game'], purposes: [P.chat, P.event], bio: 'Tân sinh viên CNTT, còn nhiều bỡ ngỡ. Mình thích anime, nhạc indie và rất muốn làm quen thêm bạn mới.', avatar: AV[0] },
  { email: 'quanghai.do@demo.hust.edu.vn', fullName: 'Đỗ Quang Hải', cohort: 'K65', faculty: SCHOOL.smse, courses: ['Khoa học vật liệu', 'Hóa lý'], interests: ['Du lịch', 'Bóng đá', 'Nhiếp ảnh'], purposes: [P.sport, P.cafe], bio: 'Anh khóa trên ngành Vật liệu, thích đi phượt và chụp ảnh. Sẵn lòng chia sẻ kinh nghiệm học tập cho các bạn.', avatar: AV[1] },
  { email: 'khanhlinh.ngo@demo.hust.edu.vn', fullName: 'Ngô Khánh Linh', cohort: 'K71', faculty: SCHOOL.sofl, courses: ['Tiếng Anh học thuật', 'Kỹ năng thuyết trình'], interests: ['Xem phim', 'Học tiếng Nhật', 'Du lịch'], purposes: [P.event, P.chat], bio: 'Sinh viên năm nhất khoa Ngoại ngữ, thích xem phim và khám phá các câu lạc bộ ở HUST. Hy vọng sớm có thêm bạn.', avatar: AV[3] },
];

/** Kiểm tra dữ liệu mẫu theo đúng quy tắc hồ sơ hiện hành (ném lỗi nếu sai). */
export function validateDemoSpecs(specs: DemoAccountSpec[] = DEMO_ACCOUNTS): void {
  if (specs.length !== 10) throw new Error('Cần đúng 10 tài khoản demo.');
  const emails = new Set<string>();
  const names = new Set<string>();
  for (const s of specs) {
    const where = s.email;
    if (!HUST_EMAIL_REGEX.test(s.email) || !s.email.endsWith(`@${DEMO_EMAIL_DOMAIN}`)) throw new Error(`Email không hợp lệ: ${where}`);
    if (s.email !== s.email.toLowerCase()) throw new Error(`Email phải viết thường: ${where}`);
    if (emails.has(s.email) || names.has(s.fullName)) throw new Error(`Trùng email/tên: ${where}`);
    emails.add(s.email);
    names.add(s.fullName);
    if (s.fullName.length < 2 || s.fullName.length > 80) throw new Error(`Họ tên: ${where}`);
    if (!HUST_COHORTS.has(s.cohort)) throw new Error(`Khóa học: ${where}`);
    if (!HUST_SCHOOLS.has(s.faculty)) throw new Error(`Khoa/Viện: ${where}`);
    if (sanitizeCourses(s.courses).length !== s.courses.length || s.courses.length < 1) throw new Error(`Môn học: ${where}`);
    if (sanitizeInterests(s.interests).length !== s.interests.length || s.interests.length < 3) throw new Error(`Sở thích: ${where}`);
    if (sanitizePurposes(s.purposes).length !== s.purposes.length || s.purposes.length < 1) throw new Error(`Mục đích: ${where}`);
    if (s.bio.length < 10 || s.bio.length > 280) throw new Error(`Giới thiệu: ${where}`);
    if (!validateAvatar(s.avatar)) throw new Error(`Ảnh đại diện: ${where}`);
  }
}

/** Sinh mật khẩu mạnh ngẫu nhiên (đủ chữ hoa, thường, số), dễ gõ khi demo. */
export function generateDemoPassword(): string {
  const pick = (chars: string, n: number) => Array.from({ length: n }, () => chars[crypto.randomInt(chars.length)]).join('');
  const pwd = `Union-${pick('ABCDEFGHJKLMNPQRSTUVWXYZ', 3)}${pick('abcdefghijkmnpqrstuvwxyz', 4)}-${pick('23456789', 4)}`;
  if (validatePasswordStrength(pwd)) throw new Error('Mật khẩu sinh ra không đạt chuẩn.');
  return pwd;
}

export interface SeedResult {
  created: string[];
  skipped: string[];
}

/**
 * Chạy trong MỘT transaction. dryRun ⇒ chỉ đọc (transaction READ ONLY), trả về những gì SẼ tạo.
 * Chỉ INSERT; email đã tồn tại (của bất kỳ ai) ⇒ bỏ qua, không sửa.
 */
export async function seedDemoAccounts(
  client: pg.ClientBase,
  password: string,
  options: { dryRun: boolean; specs?: DemoAccountSpec[] }
): Promise<SeedResult> {
  const specs = options.specs ?? DEMO_ACCOUNTS;
  validateDemoSpecs(specs);
  const strength = validatePasswordStrength(password);
  if (strength) throw new Error(strength);

  const result: SeedResult = { created: [], skipped: [] };
  await client.query(options.dryRun ? 'BEGIN READ ONLY' : 'BEGIN');
  try {
    for (const s of specs) {
      const exists = await client.query('SELECT 1 FROM users WHERE email = $1', [s.email]);
      if (exists.rowCount) {
        result.skipped.push(s.email);
        continue;
      }
      result.created.push(s.email);
      if (options.dryRun) continue;
      const { salt, hash } = await hashPassword(password);
      const now = Date.now();
      await client.query(
        `INSERT INTO users (
          id, email, password_salt, password_hash,
          email_verified, profile_completed,
          full_name, cohort, faculty, courses_json, interests_json, bio, purposes_json, avatar,
          show_in_discover, show_email_on_profile, allow_challenge_invites,
          created_at, updated_at
        ) VALUES ($1, $2, $3, $4, FALSE, TRUE, $5, $6, $7, $8, $9, $10, $11, $12, TRUE, FALSE, TRUE, $13, $13)`,
        [
          `u-${crypto.randomBytes(10).toString('hex')}`, s.email, salt, hash,
          s.fullName, s.cohort, s.faculty, JSON.stringify(s.courses), JSON.stringify(s.interests),
          s.bio, JSON.stringify(s.purposes), s.avatar, now,
        ]
      );
    }
    await client.query(options.dryRun ? 'ROLLBACK' : 'COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  }
  return result;
}
