/**
 * Dữ liệu xã hội mẫu cho 10 tài khoản demo (@demo.hust.edu.vn): bài đăng, quan tâm, bình luận,
 * bạn bè, lời mời chờ và thông báo tương ứng. Hoàn toàn giả lập.
 *
 * Nguyên tắc an toàn (xem scripts/seed-demo-social.ts):
 *   - CHỈ INSERT (ON CONFLICT DO NOTHING); không UPDATE / DELETE; không tạo tài khoản; không đụng bảng users.
 *   - Mọi tác giả / người quan tâm / người nhận thông báo / bên kết bạn đều là 1 trong 10 tài khoản demo
 *     (tra id theo email); thiếu tài khoản nào ⇒ dừng.
 *   - ID và dedupe_key ổn định ⇒ chạy lại không nhân đôi; ID đã tồn tại nhưng thuộc người khác ⇒ xung đột, dừng.
 *   - Cặp đang chặn nhau bị loại và thay bằng cặp khác trong 10 tài khoản; không thay được ⇒ dừng.
 *   - Ghi thật bắt buộc truyền đúng cụm xác nhận SOCIAL_CONFIRM_PHRASE; dry-run chạy trong transaction READ ONLY.
 * Nội dung thông báo lấy đúng khuôn của server/feed/feedStore.ts và server/social/socialStore.ts.
 */
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { FEED_FILTER_TAGS, normalizeFeedText, validateFeedCommentDraft, validateFeedPostDraft } from '../../src/utils/feedLogic.ts';
import { DEMO_ACCOUNTS, DEMO_EMAIL_DOMAIN } from './demoAccounts.ts';

export const SOCIAL_CONFIRM_PHRASE = 'SEED-SOCIAL';
export const SOCIAL_TARGETS = { posts: 20, interests: 50, comments: 32, friendships: 13, pending: 3 } as const;

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Chỉ số 0..9 theo thứ tự DEMO_ACCOUNTS. */
export interface SocialPostSpec {
  author: number;
  tag: string;
  /** Đăng cách đây bao nhiêu phút (trong 3 ngày gần nhất). */
  ago: number;
  content: string;
  interested: number[];
  comments: { by: number; text: string; /** phút sau khi bài được đăng */ after: number }[];
}

// 0 Khôi · 1 Hằng · 2 Đức Anh · 3 Bảo Châu · 4 Gia Huy · 5 Ngọc Mai · 6 Tuấn Anh · 7 Phương Thảo · 8 Quang Hải · 9 Khánh Linh
export const DEMO_SOCIAL_POSTS: SocialPostSpec[] = [
  {
    author: 0, tag: 'Tìm bạn cùng môn', ago: 3900,
    content: 'Có ai học Cấu trúc dữ liệu và giải thuật kỳ này không? Mình đang kẹt phần cây AVL với đồ thị, muốn lập nhóm 3–4 bạn cùng làm bài tập lớn, tối nào cũng được.',
    interested: [6, 7, 2],
    comments: [
      { by: 6, text: 'Mình cũng đang kẹt chỗ AVL, tối nay 8h lên thư viện nhé, mình có ghi chú phần xoay cây rồi.', after: 40 },
      { by: 0, text: 'Ok chốt luôn! Mình đặt chỗ ở tầng 2 TQB nha.', after: 55 },
    ],
  },
  {
    author: 0, tag: 'Lập trình', ago: 600,
    content: 'Vừa nộp xong bài OOP lúc 23h58, tim đập thình thịch 😅 Bài sau mình nhất định không để đến phút chót nữa. Ai còn thức thì cho mình xin một cốc cà phê ảo.',
    interested: [6, 7],
    comments: [{ by: 7, text: 'Anh ơi nộp lúc 23h58 mà vẫn kịp là có số đấy 😂', after: 25 }],
  },
  {
    author: 1, tag: 'Học tiếng Nhật', ago: 3300,
    content: 'Còn 3 tuần nữa là thi N3 rồi mà phần nghe vẫn chưa ổn... Bạn nào cũng đang ôn N3 thì ghép cặp luyện nói mỗi tối 20 phút nhé, mình sẽ gửi link phòng.',
    interested: [9, 5, 3],
    comments: [
      { by: 9, text: 'Em cũng đang ôn N3, mỗi tối 20 phút thì em tham gia được ạ. Chị gửi link giúp em nhé!', after: 120 },
      { by: 1, text: 'Được luôn em, tối nay 9h mình gửi link nhé.', after: 180 },
    ],
  },
  {
    author: 1, tag: 'Xem phim', ago: 1500,
    content: 'Tối qua xem lại Your Name lần thứ ba mà vẫn khóc. Có bạn nào muốn đi xem phim Nhật ở rạp cuối tuần này không? Mình rủ thêm vài người cho vui.',
    interested: [9, 5],
    comments: [{ by: 5, text: 'Your Name mình cũng xem ba lần rồi 😭 Cuối tuần này mình rảnh, đi rạp nào vậy bạn?', after: 90 }],
  },
  {
    author: 2, tag: 'Thể thao', ago: 4000,
    content: 'Chiều thứ Bảy 16h đá bóng ở sân trường, còn thiếu 2 người cho đủ hai đội 7 người. Trình độ vui là chính, ai muốn tham gia comment mình chốt danh sách.',
    interested: [4, 8, 0],
    comments: [
      { by: 4, text: 'Cho mình một suất, đá hậu vệ nhé 👍', after: 30 },
      { by: 8, text: 'Anh đi luôn, nhớ mang thêm áo bib cho đội kia.', after: 75 },
    ],
  },
  {
    author: 2, tag: 'Học nhóm', ago: 800,
    content: 'Môn Tín hiệu và hệ thống năm nay khó thật sự. Mình định ngồi ôn phần biến đổi Fourier ở thư viện TQB tối mai, bạn nào cùng ôn thì đi chung nhé!',
    interested: [4, 6, 0],
    comments: [
      { by: 6, text: 'Phần Fourier mình ôn xong rồi, mai ngồi cùng thì mình giải thích lại cho. Mấy giờ vậy bạn?', after: 50 },
      { by: 2, text: '7h tối nha, tầng 3 TQB.', after: 70 },
    ],
  },
  {
    author: 3, tag: 'Nhiếp ảnh', ago: 2900,
    content: 'Hôm qua dậy sớm chụp bình minh ở hồ Tây, ánh sáng đẹp lắm. Nếu có bạn nào thích chụp ảnh thì cuối tuần mình rủ đi săn ảnh phố cổ chung, máy gì cũng được.',
    interested: [5, 8],
    comments: [{ by: 8, text: 'Ảnh bình minh hồ Tây đẹp đấy, cuối tuần anh đi cùng được.', after: 100 }],
  },
  {
    author: 3, tag: 'Âm nhạc', ago: 300,
    content: 'Playlist học bài của mình tuần này toàn lo-fi và nhạc indie Việt. Bạn nào có playlist hay thì chia sẻ để mình mở rộng gu với nhé 🎧',
    interested: [7, 0, 9],
    comments: [
      { by: 7, text: 'Lo-fi với indie Việt là combo học bài hợp lý nhất rồi 🎧', after: 20 },
      { by: 0, text: 'Mình hay nghe nhạc không lời trong game, để mai gửi playlist cho bạn.', after: 80 },
    ],
  },
  {
    author: 4, tag: 'Thể thao', ago: 2200,
    content: 'Anh em K66 nào còn chơi bóng thì cuối tuần mình lập kèo giao hữu với mấy bạn khóa dưới nhé. Làm đồ án cả tuần rồi, cần ra sân xả stress một chút.',
    interested: [2, 8],
    comments: [{ by: 2, text: 'Anh Huy chốt giờ đi, bọn em đá được mà.', after: 45 }],
  },
  {
    author: 4, tag: 'Xem phim', ago: 200,
    content: 'Đồ án tốt nghiệp vẽ CAD mãi chưa xong mà mình vừa xem hết một bộ phim dài tập... Có ai biết phim nào nhẹ nhàng, vừa xem vừa không có cảm giác tội lỗi không?',
    interested: [2, 0, 7],
    comments: [
      { by: 2, text: 'Phim nào cũng được, miễn đừng thức quá 2h sáng như hôm trước 😂', after: 40 },
      { by: 7, text: 'Em gợi ý mấy bộ anime ngắn 12 tập, xem một mạch là hết, anh thử xem.', after: 90 },
    ],
  },
  {
    author: 5, tag: 'Học nhóm', ago: 3600,
    content: 'Thư viện TQB tầng 3 buổi sáng yên tĩnh lắm. Mình hay ngồi từ 8h ôn Hóa hữu cơ, bạn nào thích học yên lặng cùng thì cứ ngồi cạnh, không cần nói chuyện nhiều đâu 😊',
    interested: [1, 3],
    comments: [{ by: 1, text: 'Mai cho mình xin tham gia buổi sáng với, mình ôn N3 cũng cần chỗ yên tĩnh.', after: 150 }],
  },
  {
    author: 5, tag: 'Nhiếp ảnh', ago: 1100,
    content: 'Mới chụp được ảnh lá bàng đỏ trước cổng Parabol, màu ngược nắng đẹp bất ngờ. Ai thích chụp ảnh film thì mình muốn trao đổi về cách chọn phim và rửa ảnh.',
    interested: [3, 8, 9],
    comments: [
      { by: 3, text: 'Màu lá bàng đỏ chụp ngược nắng đẹp thật, bạn dùng máy hay điện thoại vậy?', after: 35 },
      { by: 5, text: 'Mình chụp bằng máy film cũ của bố, rửa ở tiệm gần Bạch Mai.', after: 60 },
    ],
  },
  {
    author: 6, tag: 'Cầu lông', ago: 2500,
    content: 'Tối thứ Sáu 19h mình đánh cầu lông ở nhà thi đấu, còn trống 2 chỗ. Trình độ trung bình, ai muốn đổi gió sau tuần học căng thì vào nhé.',
    interested: [0, 2],
    comments: [{ by: 2, text: 'Cho mình một chỗ nhé, 19h mình tới sớm khởi động.', after: 60 }],
  },
  {
    author: 6, tag: 'Tìm bạn cùng môn', ago: 450,
    content: 'Môn Xác suất thống kê giữa kỳ có dạng bài ước lượng khoảng tin cậy nào mọi người hay sai nhất? Mình đang tổng hợp lỗi sai thường gặp để chia sẻ cho cả nhóm, bạn nào có kinh nghiệm bổ sung nhé.',
    interested: [0, 7, 5],
    comments: [
      { by: 7, text: 'Em chưa học tới đó, nhưng anh tổng hợp xong cho em xin với nhé!', after: 15 },
      { by: 0, text: 'Mình hay sai chỗ chọn phân phối t hay phân phối chuẩn, bạn nhớ ghi chú phần đó.', after: 30 },
    ],
  },
  {
    author: 7, tag: 'Âm nhạc', ago: 3100,
    content: 'Tân sinh viên tìm nhạc chill để học bài, các anh chị cho mình xin gợi ý với ạ! Mình đang nghe nhiều nhất là nhạc indie và OST anime.',
    interested: [0, 9],
    comments: [{ by: 3, text: 'Mình gợi ý lo-fi hoặc nhạc không lời, học bài đỡ phân tâm lắm bạn ơi.', after: 80 }],
  },
  {
    author: 7, tag: 'Lập trình', ago: 120,
    content: 'Lần đầu tiên chạy được chương trình in ra bảng cửu chương mà không báo lỗi, vui như trúng số vậy 🥹 Các anh chị khóa trên có lời khuyên gì cho người mới học lập trình không ạ?',
    interested: [0, 6, 9],
    comments: [
      { by: 6, text: 'Chúc mừng em! Lần đầu nào cũng vui như vậy. Cứ code đều mỗi ngày là tiến bộ nhanh.', after: 20 },
      { by: 0, text: 'Mới học thì nên làm nhiều bài nhỏ, đừng ngại hỏi nhé. Tuần sau anh em mình ngồi code chung.', after: 45 },
    ],
  },
  {
    author: 8, tag: 'Nhiếp ảnh', ago: 1800,
    content: 'Chuyến phượt Hà Giang đợt trước mình chụp được khá nhiều ảnh đẹp, định rửa vài tấm để tặng các bạn trong nhóm. Ai muốn đi chuyến sau cùng thì để lại bình luận nhé.',
    interested: [3, 4],
    comments: [
      { by: 3, text: 'Em muốn đi chuyến sau, anh Hải cho em xin lịch với ạ!', after: 90 },
      { by: 4, text: 'Em cũng đi, nhưng phải qua đợt bảo vệ đồ án đã.', after: 140 },
    ],
  },
  {
    author: 8, tag: 'Tìm bạn cùng môn', ago: 950,
    content: 'Các em K67–K70 học Hóa lý hoặc Khoa học vật liệu mà còn thắc mắc phần cân bằng pha thì cứ nhắn anh, anh có tài liệu và đề các năm trước, hướng dẫn miễn phí.',
    interested: [2, 4, 5],
    comments: [
      { by: 5, text: 'Em cảm ơn anh, em đang cần đề Hóa lý các năm trước ạ.', after: 30 },
      { by: 4, text: 'Anh Hải ơi cho em xin cả bộ đề nhé!', after: 50 },
    ],
  },
  {
    author: 9, tag: 'Học tiếng Nhật', ago: 2700,
    content: 'Em năm nhất, vừa đăng ký học thêm tiếng Nhật ở CLB ngoại ngữ. Có anh chị nào đã học qua có thể chia sẻ cách học Hiragana nhanh không ạ?',
    interested: [1, 3],
    comments: [{ by: 1, text: 'Chị học Hiragana bằng flashcard mỗi ngày 15 phút, em thử xem. Sáng thứ Bảy chị chia sẻ thêm cho.', after: 70 }],
  },
  {
    author: 9, tag: 'Xem phim', ago: 60,
    content: 'Câu lạc bộ phim của khoa tuần này chiếu phim ngoài trời ở sân khoa vào tối thứ Năm. Bạn nào muốn đi cùng thì comment nhé, mình đi chung cho đỡ lạc đường 😄',
    interested: [1, 7],
    comments: [
      { by: 7, text: 'Tối thứ Năm mình đi được! Mấy giờ chiếu vậy bạn?', after: 10 },
      { by: 9, text: '7h30 tối nhé, mình giữ chỗ cho cả nhóm.', after: 25 },
    ],
  },
];

/** Kết bạn đã chấp nhận: người gửi → người nhận, chấp nhận cách đây `daysAgo` ngày. */
export const DEMO_SOCIAL_FRIENDS: { from: number; to: number; daysAgo: number }[] = [
  { from: 0, to: 6, daysAgo: 41 }, { from: 0, to: 7, daysAgo: 33 }, { from: 6, to: 7, daysAgo: 30 },
  { from: 1, to: 9, daysAgo: 27 }, { from: 1, to: 5, daysAgo: 24 }, { from: 2, to: 4, daysAgo: 21 },
  { from: 2, to: 8, daysAgo: 18 }, { from: 4, to: 8, daysAgo: 16 }, { from: 3, to: 9, daysAgo: 13 },
  { from: 3, to: 5, daysAgo: 11 }, { from: 5, to: 9, daysAgo: 9 }, { from: 0, to: 2, daysAgo: 7 },
  { from: 7, to: 9, daysAgo: 5 },
];

/** Lời mời đang chờ: gửi cách đây `hoursAgo` giờ. */
export const DEMO_SOCIAL_PENDING: { from: number; to: number; hoursAgo: number }[] = [
  { from: 8, to: 0, hoursAgo: 50 }, { from: 3, to: 7, hoursAgo: 30 }, { from: 1, to: 2, hoursAgo: 20 },
];

const pad2 = (n: number) => String(n).padStart(2, '0');
export const demoPostId = (p: number) => `post-demo-${pad2(p + 1)}`;
export const demoCommentId = (p: number, k: number) => `c-demo-${pad2(p + 1)}-${k + 1}`;
export const demoRequestId = (from: number, to: number) => `fr-demo-${from}-${to}`;
const pairIdx = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);

/** Kiểm tra dữ liệu mẫu (số lượng mục tiêu, tag, độ dài, không trùng lặp, thời gian hợp lệ). Ném lỗi nếu sai. */
export function validateSocialSpec(): void {
  const T = SOCIAL_TARGETS;
  const fail = (m: string): never => { throw new Error(`Dữ liệu seed xã hội không hợp lệ: ${m}`); };
  if (DEMO_ACCOUNTS.length !== 10) fail('cần đúng 10 tài khoản demo');
  if (DEMO_SOCIAL_POSTS.length !== T.posts) fail(`cần ${T.posts} bài`);
  const interests = DEMO_SOCIAL_POSTS.reduce((n, p) => n + p.interested.length, 0);
  const comments = DEMO_SOCIAL_POSTS.reduce((n, p) => n + p.comments.length, 0);
  if (interests !== T.interests) fail(`cần ${T.interests} lượt quan tâm (đang ${interests})`);
  if (comments !== T.comments) fail(`cần ${T.comments} bình luận (đang ${comments})`);
  if (DEMO_SOCIAL_FRIENDS.length !== T.friendships) fail(`cần ${T.friendships} quan hệ bạn bè`);
  if (DEMO_SOCIAL_PENDING.length !== T.pending) fail(`cần ${T.pending} lời mời chờ`);
  const okIdx = (i: number) => Number.isInteger(i) && i >= 0 && i < 10;
  const texts = new Set<string>();
  const allowedTags = new Set(FEED_FILTER_TAGS.filter((t) => t !== 'Tất cả'));
  DEMO_SOCIAL_POSTS.forEach((p, i) => {
    const w = `bài ${i + 1}`;
    if (!okIdx(p.author)) fail(`${w}: tác giả`);
    if (!allowedTags.has(p.tag)) fail(`${w}: tag "${p.tag}" không thuộc FEED_FILTER_TAGS`);
    if (!validateFeedPostDraft(p.content, p.tag).valid) fail(`${w}: nội dung/tag không hợp lệ`);
    const key = normalizeFeedText(p.content).toLowerCase();
    if (texts.has(key)) fail(`${w}: trùng nội dung`);
    texts.add(key);
    if (!(p.ago >= 30 && p.ago <= 3 * 24 * 60)) fail(`${w}: phải đăng trong 3 ngày gần nhất`);
    if (new Set(p.interested).size !== p.interested.length) fail(`${w}: quan tâm trùng người`);
    for (const u of p.interested) if (!okIdx(u) || u === p.author) fail(`${w}: người quan tâm không hợp lệ`);
    let last = 0;
    p.comments.forEach((c, k) => {
      if (!okIdx(c.by)) fail(`${w}: người bình luận`);
      if (!validateFeedCommentDraft(c.text).valid) fail(`${w}: bình luận ${k + 1} không hợp lệ`);
      const ck = normalizeFeedText(c.text).toLowerCase();
      if (texts.has(ck)) fail(`${w}: bình luận ${k + 1} trùng nội dung`);
      texts.add(ck);
      if (c.after < last || c.after > p.ago - 5) fail(`${w}: thời gian bình luận ${k + 1}`);
      last = c.after;
    });
  });
  const seen = new Set<string>();
  for (const f of [...DEMO_SOCIAL_FRIENDS, ...DEMO_SOCIAL_PENDING]) {
    if (!okIdx(f.from) || !okIdx(f.to) || f.from === f.to) fail('cặp kết bạn không hợp lệ');
    const k = pairIdx(f.from, f.to);
    if (seen.has(k)) fail(`cặp kết bạn trùng ${k}`);
    seen.add(k);
  }
}

// ---------- Kế hoạch (chỉ đọc) ----------

interface PostRow { id: string; author: string; content: string; tag: string; createdAt: number; isNew: boolean }
interface InterestRow { postId: string; userId: string; createdAt: number; isNew: boolean }
interface CommentRow { id: string; postId: string; author: string; text: string; createdAt: number; isNew: boolean }
interface FriendRow {
  requestId: string; sender: string; receiver: string; pairKey: string;
  requestCreatedAt: number; acceptedAt: number; requestIsNew: boolean; friendshipIsNew: boolean;
}
interface PendingRow { requestId: string; sender: string; receiver: string; pairKey: string; createdAt: number; isNew: boolean }
interface NotificationRow {
  recipientId: string; dedupeKey: string; actorId: string; actorName: string; type: string; title: string; body: string;
  tone: 'info' | 'success'; targetKind: string; targetId: string | null; partnerId: string | null; isRead: boolean; createdAt: number; isNew: boolean;
}

export interface SocialPlan {
  posts: PostRow[];
  interests: InterestRow[];
  comments: CommentRow[];
  friends: FriendRow[];
  pending: PendingRow[];
  notifications: NotificationRow[];
  conflicts: string[];
  warnings: string[];
  replacements: string[];
  demoUserIds: string[];
}

export interface SocialSummary {
  posts: { total: number; created: number };
  interests: { total: number; created: number };
  comments: { total: number; created: number };
  friendships: { total: number; created: number };
  friendRequestsAccepted: { total: number; created: number };
  pending: { total: number; created: number };
  notifications: { total: number; created: number };
}

export function summarizePlan(plan: SocialPlan): SocialSummary {
  const s = <T extends { isNew: boolean }>(rows: T[]) => ({ total: rows.length, created: rows.filter((r) => r.isNew).length });
  return {
    posts: s(plan.posts),
    interests: s(plan.interests),
    comments: s(plan.comments),
    friendships: { total: plan.friends.length, created: plan.friends.filter((f) => f.friendshipIsNew).length },
    friendRequestsAccepted: { total: plan.friends.length, created: plan.friends.filter((f) => f.requestIsNew).length },
    pending: s(plan.pending),
    notifications: s(plan.notifications),
  };
}

const sortedPair = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);
const pairKeyOf = (a: string, b: string) => { const [x, y] = sortedPair(a, b); return `${x}::${y}`; };

export async function planDemoSocial(db: pg.ClientBase, now: number): Promise<SocialPlan> {
  validateSocialSpec();
  const emails = DEMO_ACCOUNTS.map((a) => a.email);
  if (!emails.every((e) => e === e.toLowerCase() && e.endsWith(`@${DEMO_EMAIL_DOMAIN}`))) {
    throw new Error('Danh sách tài khoản demo chứa email ngoài @demo.hust.edu.vn. Dừng.');
  }
  const userRes = await db.query<{ id: string; email: string; full_name: string }>(
    'SELECT id, email, full_name FROM users WHERE email = ANY($1::text[])',
    [emails]
  );
  const byEmail = new Map(userRes.rows.map((r) => [r.email, r]));
  const missing = emails.filter((e) => !byEmail.has(e));
  if (missing.length > 0) throw new Error(`Thiếu ${missing.length} tài khoản demo (không tạo mới): ${missing.join(', ')}. Dừng.`);
  const ids = emails.map((e) => byEmail.get(e)!.id);
  const names = emails.map((e) => byEmail.get(e)!.full_name || 'Sinh viên HUST');
  const demoSet = new Set(ids);
  if (demoSet.size !== 10) throw new Error('Id tài khoản demo không duy nhất. Dừng.');

  const plan: SocialPlan = {
    posts: [], interests: [], comments: [], friends: [], pending: [], notifications: [],
    conflicts: [], warnings: [], replacements: [], demoUserIds: ids,
  };

  // Chặn giữa các tài khoản demo (hai chiều).
  const blockRes = await db.query<{ blocker_id: string; blocked_id: string }>(
    'SELECT blocker_id, blocked_id FROM user_blocks WHERE blocker_id = ANY($1::text[]) AND blocked_id = ANY($1::text[])',
    [ids]
  );
  const blocked = new Set(blockRes.rows.map((r) => pairKeyOf(r.blocker_id, r.blocked_id)));
  const isBlocked = (i: number, j: number) => blocked.has(pairKeyOf(ids[i], ids[j]));

  // ---- Bài đăng ----
  const postIds = DEMO_SOCIAL_POSTS.map((_, p) => demoPostId(p));
  const postExisting = new Map(
    (await db.query<{ id: string; author_id: string; content: string; tag: string }>(
      'SELECT id, author_id, content, tag FROM feed_posts WHERE id = ANY($1::text[])', [postIds]
    )).rows.map((r) => [r.id, r])
  );
  DEMO_SOCIAL_POSTS.forEach((spec, p) => {
    const id = postIds[p];
    const ex = postExisting.get(id);
    if (ex && ex.author_id !== ids[spec.author]) plan.conflicts.push(`Bài ${id} đã tồn tại nhưng thuộc tác giả khác (không ghi đè).`);
    else if (ex && (ex.content !== spec.content || ex.tag !== spec.tag)) plan.warnings.push(`Bài ${id} đã được chỉnh sửa: giữ nguyên, không ghi đè.`);
    plan.posts.push({ id, author: ids[spec.author], content: spec.content, tag: spec.tag, createdAt: now - spec.ago * MIN, isNew: !ex });
  });

  // ---- Quan tâm (thay thế nếu cặp bị chặn) ----
  const interestExisting = new Set(
    (await db.query<{ post_id: string; user_id: string }>(
      'SELECT post_id, user_id FROM feed_interests WHERE post_id = ANY($1::text[])', [postIds]
    )).rows.map((r) => `${r.post_id}|${r.user_id}`)
  );
  DEMO_SOCIAL_POSTS.forEach((spec, p) => {
    const chosen: number[] = spec.interested.filter((u) => !isBlocked(u, spec.author));
    for (const gone of spec.interested.filter((u) => !chosen.includes(u))) {
      let found = -1;
      for (let step = 1; step <= 10 && found < 0; step++) {
        const u = (gone + step) % 10;
        if (u !== spec.author && !spec.interested.includes(u) && !chosen.includes(u) && !isBlocked(u, spec.author)) found = u;
      }
      if (found < 0) throw new Error(`Không tìm được người quan tâm thay thế an toàn cho ${postIds[p]}. Dừng.`);
      plan.replacements.push(`Quan tâm ${postIds[p]}: thay ${names[gone]} bằng ${names[found]} (đang chặn nhau).`);
      chosen.push(found);
    }
    chosen.forEach((u, k) => {
      const after = Math.min(spec.ago - 5, 10 + ((p * 53 + k * 131) % 700));
      plan.interests.push({
        postId: postIds[p], userId: ids[u], createdAt: now - (spec.ago - after) * MIN,
        isNew: !interestExisting.has(`${postIds[p]}|${ids[u]}`),
      });
    });
  });

  // ---- Bình luận (thay người bình luận nếu bị chặn với tác giả bài) ----
  const commentIds = DEMO_SOCIAL_POSTS.flatMap((s, p) => s.comments.map((_, k) => demoCommentId(p, k)));
  const commentExisting = new Map(
    (await db.query<{ id: string; post_id: string; author_id: string }>(
      'SELECT id, post_id, author_id FROM feed_comments WHERE id = ANY($1::text[])', [commentIds]
    )).rows.map((r) => [r.id, r])
  );
  DEMO_SOCIAL_POSTS.forEach((spec, p) => {
    spec.comments.forEach((c, k) => {
      let by = c.by;
      if (by !== spec.author && isBlocked(by, spec.author)) {
        let found = -1;
        for (let step = 1; step <= 10 && found < 0; step++) {
          const u = (c.by + step) % 10;
          if (u !== spec.author && !isBlocked(u, spec.author)) found = u;
        }
        if (found < 0) throw new Error(`Không tìm được người bình luận thay thế an toàn cho ${postIds[p]}. Dừng.`);
        plan.replacements.push(`Bình luận ${demoCommentId(p, k)}: thay ${names[by]} bằng ${names[found]} (đang chặn nhau).`);
        by = found;
      }
      const id = demoCommentId(p, k);
      const ex = commentExisting.get(id);
      if (ex && (ex.post_id !== postIds[p] || ex.author_id !== ids[by])) {
        plan.conflicts.push(`Bình luận ${id} đã tồn tại nhưng thuộc bài/tác giả khác (không ghi đè).`);
      }
      plan.comments.push({ id, postId: postIds[p], author: ids[by], text: c.text, createdAt: now - (spec.ago - c.after) * MIN, isNew: !ex });
    });
  });

  // ---- Bạn bè và lời mời chờ ----
  const friendExisting = new Set(
    (await db.query<{ pair_key: string }>(
      'SELECT pair_key FROM friendships WHERE user_a = ANY($1::text[]) AND user_b = ANY($1::text[])', [ids]
    )).rows.map((r) => r.pair_key)
  );
  const reqRes = await db.query<{ id: string; sender_id: string; receiver_id: string; pair_key: string; status: string }>(
    'SELECT id, sender_id, receiver_id, pair_key, status FROM friend_requests WHERE sender_id = ANY($1::text[]) AND receiver_id = ANY($1::text[])',
    [ids]
  );
  const reqById = new Map(reqRes.rows.map((r) => [r.id, r]));
  const pendingByPair = new Map(reqRes.rows.filter((r) => r.status === 'pending').map((r) => [r.pair_key, r.id]));

  // Ứng viên: danh sách chính trước, rồi các cặp còn lại (theo thứ tự cố định) làm dự phòng.
  const primaryFriends = DEMO_SOCIAL_FRIENDS.map((f) => ({ from: f.from, to: f.to }));
  const primaryPending = DEMO_SOCIAL_PENDING.map((f) => ({ from: f.from, to: f.to }));
  const allPairs: { from: number; to: number }[] = [];
  for (let i = 0; i < 10; i++) for (let j = i + 1; j < 10; j++) allPairs.push({ from: i, to: j });
  const used = new Set<string>();
  const wrongOwner = (id: string, from: number, to: number) => {
    const r = reqById.get(id);
    return !!r && (r.sender_id !== ids[from] || r.receiver_id !== ids[to]);
  };

  const friendCandidates = [...primaryFriends, ...allPairs.filter((c) => !primaryPending.concat(primaryFriends).some((q) => pairIdx(q.from, q.to) === pairIdx(c.from, c.to)))];
  const primaryFriendKeys = new Set(primaryFriends.map((c) => pairIdx(c.from, c.to)));
  const primaryPendingKeys = new Set(primaryPending.map((c) => pairIdx(c.from, c.to)));
  for (const cand of friendCandidates) {
    if (plan.friends.length >= SOCIAL_TARGETS.friendships) break;
    const k = pairIdx(cand.from, cand.to);
    if (used.has(k)) continue;
    if (isBlocked(cand.from, cand.to)) {
      if (primaryFriendKeys.has(k)) plan.replacements.push(`Bạn bè ${names[cand.from]} – ${names[cand.to]}: bỏ vì đang chặn nhau, dùng cặp thay thế.`);
      continue;
    }
    used.add(k);
    const meta = DEMO_SOCIAL_FRIENDS.find((f) => pairIdx(f.from, f.to) === k);
    const slot = plan.friends.length;
    const acceptedAt = now - (meta?.daysAgo ?? 3 + slot) * DAY;
    const requestId = demoRequestId(cand.from, cand.to);
    if (wrongOwner(requestId, cand.from, cand.to)) plan.conflicts.push(`Lời mời ${requestId} đã tồn tại nhưng thuộc cặp khác (không ghi đè).`);
    const pairKey = pairKeyOf(ids[cand.from], ids[cand.to]);
    plan.friends.push({
      requestId, sender: ids[cand.from], receiver: ids[cand.to], pairKey,
      requestCreatedAt: acceptedAt - (3 + (slot % 5)) * HOUR, acceptedAt,
      requestIsNew: !reqById.has(requestId), friendshipIsNew: !friendExisting.has(pairKey),
    });
  }
  if (plan.friends.length < SOCIAL_TARGETS.friendships) throw new Error('Không đủ cặp bạn bè an toàn trong 10 tài khoản demo. Dừng.');

  const pendingCandidates = [...primaryPending, ...allPairs];
  for (const cand of pendingCandidates) {
    if (plan.pending.length >= SOCIAL_TARGETS.pending) break;
    const k = pairIdx(cand.from, cand.to);
    if (used.has(k)) continue;
    if (isBlocked(cand.from, cand.to)) {
      if (primaryPendingKeys.has(k)) plan.replacements.push(`Lời mời chờ ${names[cand.from]} → ${names[cand.to]}: bỏ vì đang chặn nhau, dùng cặp thay thế.`);
      continue;
    }
    const pairKey = pairKeyOf(ids[cand.from], ids[cand.to]);
    if (friendExisting.has(pairKey)) continue;
    const requestId = demoRequestId(cand.from, cand.to);
    const otherPending = pendingByPair.get(pairKey);
    if (otherPending && otherPending !== requestId) continue;
    if (wrongOwner(requestId, cand.from, cand.to)) continue;
    used.add(k);
    const meta = DEMO_SOCIAL_PENDING.find((f) => pairIdx(f.from, f.to) === k && f.from === cand.from);
    const hours = meta?.hoursAgo ?? 12 + plan.pending.length * 7;
    plan.pending.push({ requestId, sender: ids[cand.from], receiver: ids[cand.to], pairKey, createdAt: now - hours * HOUR, isNew: !reqById.has(requestId) });
    if (!primaryPendingKeys.has(k)) plan.replacements.push(`Lời mời chờ: dùng cặp thay thế ${names[cand.from]} → ${names[cand.to]}.`);
  }
  if (plan.pending.length < SOCIAL_TARGETS.pending) throw new Error('Không đủ cặp lời mời chờ an toàn trong 10 tài khoản demo. Dừng.');

  // ---- Thông báo (đúng khuôn của feedStore / socialStore) ----
  const nameOf = new Map(ids.map((id, i) => [id, names[i]]));
  const postById = new Map(plan.posts.map((p) => [p.id, p]));
  const notes: Omit<NotificationRow, 'isNew'>[] = [];
  for (const it of plan.interests) {
    const post = postById.get(it.postId)!;
    if (post.author === it.userId) continue;
    const name = nameOf.get(it.userId)!;
    notes.push({
      recipientId: post.author, dedupeKey: `feed-interest:${it.postId}:${it.userId}`, actorId: it.userId, actorName: name,
      type: 'feed_interest', title: `${name} quan tâm bài viết của bạn`, body: `"${post.content.slice(0, 75)}"`,
      tone: 'info', targetKind: 'feed_post', targetId: it.postId, partnerId: it.userId, isRead: false, createdAt: it.createdAt,
    });
  }
  for (const c of plan.comments) {
    const post = postById.get(c.postId)!;
    if (post.author === c.author) continue;
    const name = nameOf.get(c.author)!;
    notes.push({
      recipientId: post.author, dedupeKey: `feed-comment:${c.id}`, actorId: c.author, actorName: name,
      type: 'feed_comment', title: `${name} đã bình luận bài viết của bạn`, body: `"${c.text.slice(0, 85)}"`,
      tone: 'info', targetKind: 'feed_post', targetId: post.id, partnerId: c.author, isRead: false, createdAt: c.createdAt,
    });
  }
  const received = (r: { requestId: string; sender: string; receiver: string }, createdAt: number, isRead: boolean) => {
    const name = nameOf.get(r.sender)!;
    notes.push({
      recipientId: r.receiver, dedupeKey: `friend-req-received:${r.requestId}`, actorId: r.sender, actorName: name,
      type: 'friend_request_received', title: 'Lời mời kết bạn mới', body: `${name} đã gửi lời mời kết bạn cho bạn.`,
      tone: 'info', targetKind: 'friend_requests', targetId: r.requestId, partnerId: r.sender, isRead, createdAt,
    });
  };
  for (const f of plan.friends) {
    received(f, f.requestCreatedAt, true); // người nhận đã xử lý lời mời ⇒ đã đọc
    const actor = nameOf.get(f.receiver)!;
    notes.push({
      recipientId: f.sender, dedupeKey: `friend-req-accepted:${f.requestId}`, actorId: f.receiver, actorName: actor,
      type: 'friend_request_accepted', title: 'Lời mời kết bạn đã được chấp nhận',
      body: `${actor} đã chấp nhận lời mời kết bạn của bạn! Đã mở khóa Nhắn tin.`,
      tone: 'success', targetKind: 'messages', targetId: null, partnerId: f.receiver, isRead: false, createdAt: f.acceptedAt,
    });
    notes.push({
      recipientId: f.sender, dedupeKey: `friend-notice:accepted:${f.requestId}`, actorId: f.receiver, actorName: actor,
      type: 'friend_notice', title: 'Kết bạn',
      body: `${actor} đã chấp nhận lời mời kết bạn! Hai bạn đã mở khóa Nhắn tin và Thử thách 3 phút.`,
      tone: 'success', targetKind: 'friend_requests', targetId: f.requestId, partnerId: null, isRead: false, createdAt: f.acceptedAt,
    });
  }
  for (const r of plan.pending) received(r, r.createdAt, false);

  const keys = notes.map((n) => n.dedupeKey);
  const noteExisting = new Map(
    (await db.query<{ recipient_id: string; dedupe_key: string; type: string; target_id: string | null }>(
      'SELECT recipient_id, dedupe_key, type, target_id FROM notifications WHERE recipient_id = ANY($1::text[]) AND dedupe_key = ANY($2::text[])',
      [ids, keys]
    )).rows.map((r) => [`${r.recipient_id}|${r.dedupe_key}`, r])
  );
  for (const n of notes) {
    const ex = noteExisting.get(`${n.recipientId}|${n.dedupeKey}`);
    if (ex && (ex.type !== n.type || (ex.target_id ?? null) !== n.targetId)) {
      plan.conflicts.push(`Thông báo ${n.dedupeKey} đã tồn tại nhưng khác loại/đích (không ghi đè).`);
    }
    plan.notifications.push({ ...n, isNew: !ex });
  }

  // Chốt chặn cuối: mọi người dùng tham chiếu đều thuộc 10 tài khoản demo.
  const refs = [
    ...plan.posts.map((r) => r.author), ...plan.interests.map((r) => r.userId), ...plan.comments.map((r) => r.author),
    ...plan.friends.flatMap((r) => [r.sender, r.receiver]), ...plan.pending.flatMap((r) => [r.sender, r.receiver]),
    ...plan.notifications.flatMap((r) => [r.recipientId, r.actorId]),
  ];
  if (refs.some((id) => !demoSet.has(id))) throw new Error('Phát hiện tham chiếu ngoài 10 tài khoản demo. Dừng.');
  return plan;
}

// ---------- Thực thi ----------

export interface SeedSocialOptions {
  dryRun: boolean;
  /** Bắt buộc đúng SOCIAL_CONFIRM_PHRASE khi ghi thật. */
  confirmation?: string;
  now?: number;
  /** Chỉ dùng trong kiểm thử: chạy sau khi INSERT xong, trước COMMIT (ném lỗi ⇒ rollback toàn bộ). */
  beforeCommit?: () => Promise<void>;
}

export function isValidConfirmation(input: string | undefined | null): boolean {
  return input === SOCIAL_CONFIRM_PHRASE;
}

async function expectInserted(label: string, rowCount: number | null, expected: number): Promise<void> {
  if ((rowCount ?? 0) !== expected) throw new Error(`Số dòng ghi "${label}" (${rowCount ?? 0}) khác kế hoạch (${expected}). Rollback.`);
}

/** Chạy trong MỘT transaction: dryRun ⇒ READ ONLY + ROLLBACK; ghi thật ⇒ cần xác nhận đúng, lỗi ⇒ ROLLBACK. */
export async function seedDemoSocial(db: pg.ClientBase, options: SeedSocialOptions): Promise<{ plan: SocialPlan; summary: SocialSummary }> {
  if (!options.dryRun && !isValidConfirmation(options.confirmation)) {
    throw new Error(`Thiếu hoặc sai cụm xác nhận (cần đúng "${SOCIAL_CONFIRM_PHRASE}"). Không ghi gì.`);
  }
  const now = options.now ?? Date.now();
  await db.query(options.dryRun ? 'BEGIN READ ONLY' : 'BEGIN');
  try {
    if (!options.dryRun) {
      // Khóa chia sẻ 10 hàng tài khoản demo: không bị xóa giữa chừng. Không sửa dữ liệu.
      await db.query('SELECT id FROM users WHERE email = ANY($1::text[]) FOR SHARE', [DEMO_ACCOUNTS.map((a) => a.email)]);
    }
    const plan = await planDemoSocial(db, now);
    const summary = summarizePlan(plan);
    if (!options.dryRun) {
      if (plan.conflicts.length > 0) throw new Error(`Có xung đột dữ liệu, không ghi:\n- ${plan.conflicts.join('\n- ')}`);
      for (const p of plan.posts.filter((r) => r.isNew)) {
        const r = await db.query('INSERT INTO feed_posts (id, author_id, content, tag, created_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING', [p.id, p.author, p.content, p.tag, p.createdAt]);
        await expectInserted(`bài ${p.id}`, r.rowCount, 1);
      }
      for (const i of plan.interests.filter((r) => r.isNew)) {
        const r = await db.query('INSERT INTO feed_interests (post_id, user_id, created_at) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [i.postId, i.userId, i.createdAt]);
        await expectInserted(`quan tâm ${i.postId}`, r.rowCount, 1);
      }
      for (const c of plan.comments.filter((r) => r.isNew)) {
        const r = await db.query('INSERT INTO feed_comments (id, post_id, author_id, text, created_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING', [c.id, c.postId, c.author, c.text, c.createdAt]);
        await expectInserted(`bình luận ${c.id}`, r.rowCount, 1);
      }
      for (const f of plan.friends) {
        if (f.requestIsNew) {
          const r = await db.query(
            `INSERT INTO friend_requests (id, sender_id, receiver_id, pair_key, status, created_at, updated_at) VALUES ($1,$2,$3,$4,'accepted',$5,$6) ON CONFLICT (id) DO NOTHING`,
            [f.requestId, f.sender, f.receiver, f.pairKey, f.requestCreatedAt, f.acceptedAt]
          );
          await expectInserted(`lời mời ${f.requestId}`, r.rowCount, 1);
        }
        if (f.friendshipIsNew) {
          const [a, b] = sortedPair(f.sender, f.receiver);
          const r = await db.query('INSERT INTO friendships (pair_key, user_a, user_b, created_at) VALUES ($1,$2,$3,$4) ON CONFLICT (pair_key) DO NOTHING', [f.pairKey, a, b, f.acceptedAt]);
          await expectInserted(`bạn bè ${f.pairKey}`, r.rowCount, 1);
        }
      }
      for (const r of plan.pending.filter((x) => x.isNew)) {
        const res = await db.query(
          `INSERT INTO friend_requests (id, sender_id, receiver_id, pair_key, status, created_at, updated_at) VALUES ($1,$2,$3,$4,'pending',$5,$5) ON CONFLICT (id) DO NOTHING`,
          [r.requestId, r.sender, r.receiver, r.pairKey, r.createdAt]
        );
        await expectInserted(`lời mời chờ ${r.requestId}`, res.rowCount, 1);
      }
      for (const n of plan.notifications.filter((x) => x.isNew)) {
        const r = await db.query(
          `INSERT INTO notifications (id, recipient_id, dedupe_key, actor_id, actor_name, type, title, body, tone, target_kind, target_id, partner_id, is_read, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT (recipient_id, dedupe_key) DO NOTHING`,
          [`ntf-${randomUUID()}`, n.recipientId, n.dedupeKey, n.actorId, n.actorName, n.type, n.title, n.body, n.tone, n.targetKind, n.targetId, n.partnerId, n.isRead, n.createdAt]
        );
        await expectInserted(`thông báo ${n.dedupeKey}`, r.rowCount, 1);
      }
      await options.beforeCommit?.();
    }
    await db.query(options.dryRun ? 'ROLLBACK' : 'COMMIT');
    return { plan, summary };
  } catch (err) {
    await db.query('ROLLBACK').catch(() => undefined);
    throw err;
  }
}
