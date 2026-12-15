import type {
  ChallengePrompt,
  FeedPost,
  QuickUpdateTemplate,
  ReactionLabel,
  SharedSpace,
  StudentProfile,
} from '../types/union.ts';

export const ASSETS = {
  welcomeIllustration: '/src/assets/images/union_welcome_friends_1794933121804.jpg',
  minhAnh: '/src/assets/images/avatar_minh_anh_1794933122152.jpg',
  quangHuy: '/src/assets/images/avatar_quang_huy_1794933122544.jpg',
  ducMinh: '/src/assets/images/avatar_duc_minh_1794933123806.jpg',
  thaoLinh: '/src/assets/images/avatar_thao_linh_1794933124049.jpg',
} as const;

export const HUST_UNIVERSITY_NAME = 'Đại học Bách khoa Hà Nội (HUST)';

export const HUST_COHORTS: string[] = [
  'K65',
  'K66',
  'K67',
  'K68',
  'K69',
  'K70',
  'K71',
];

export const HUST_SCHOOLS: string[] = [
  'Trường Công nghệ Thông tin & Truyền thông (SoICT)',
  'Trường Điện - Điện tử (SEEE)',
  'Trường Cơ khí (SME)',
  'Trường Hóa & Khoa học Sự sống (SCLS)',
  'Trường Vật liệu (SMSE)',
  'Trường Kinh tế (SEM)',
  'Khoa Toán - Tin (FAMI)',
  'Khoa Ngoại ngữ (SOFL)',
];

export const HUST_COURSES: string[] = [
  'ITSS2 (IT4549)',
  'Cấu trúc dữ liệu & Giải thuật',
  'Cơ sở dữ liệu',
  'Giải tích 1',
  'Giải tích 2',
  'Đại số tuyến tính',
  'Tiếng Nhật chuyên ngành',
  'Kỹ thuật lập trình',
  'Vật lý đại cương 1',
  'Xác suất thống kê',
  'Kinh tế học đại cương',
  'Triết học Mác - Lênin',
];

export const ALL_INTEREST_TAGS: string[] = [
  'Xem phim',
  'Âm nhạc',
  'Game',
  'Anime',
  'Bóng đá',
  'Cầu lông',
  'Du lịch',
  'Nhiếp ảnh',
  'Đọc sách',
  'Lập trình',
  'Học tiếng Nhật',
];

export const CONNECTION_PURPOSES: string[] = [
  'Tìm bạn trò chuyện',
  'Học nhóm cùng tiến bộ',
  'Chơi thể thao cuối tuần',
  'Đi workshop & sự kiện HUST',
  'Khám phá quán cà phê quanh Bách khoa',
];

export const LIGHT_REACTION_LABELS: ReactionLabel[] = [
  'Hay quá!',
  'Đồng cảm',
  'Cố lên!',
  'Mình cũng vậy',
];

export const QUICK_UPDATE_OPTIONS: {
  title: QuickUpdateTemplate;
  subtitle: string;
}[] = [
  {
    title: 'Hôm nay mình vui',
    subtitle: 'Một niềm vui nhỏ sau giờ học ở Bách khoa',
  },
  {
    title: 'Vừa hoàn thành một mục tiêu',
    subtitle: 'Xong bài lab, nộp đồ án hoặc vượt qua deadline',
  },
  {
    title: 'Đang nghe nhạc',
    subtitle: 'Chia sẻ nhịp chill nhẹ nhàng lúc ôn bài',
  },
  {
    title: 'Vừa xem phim',
    subtitle: 'Vừa xem xong một bộ phim hay cuối ngày',
  },
  {
    title: 'Đang nghỉ ngơi',
    subtitle: 'Tạm nạp lại năng lượng sau ngày học dài',
  },
  {
    title: 'Chia sẻ một điều mới',
    subtitle: 'Góc học mới ở TQB hoặc điều thú vị vừa khám phá',
  },
];

export const INITIAL_ME: StudentProfile = {
  id: 'me',
  name: 'Minh Anh',
  year: 'K69',
  university: HUST_UNIVERSITY_NAME,
  faculty: HUST_SCHOOLS[0],
  courses: ['ITSS2 (IT4549)', 'Cấu trúc dữ liệu & Giải thuật'],
  avatar: ASSETS.minhAnh,
  bio: 'Sinh viên SoICT K69 thích xem phim indie, nghe nhạc lo-fi ở thư viện Tạ Quang Bửu và đánh cầu lông cuối tuần.',
  interests: ['Xem phim', 'Âm nhạc', 'Cầu lông', 'Lập trình'],
  purposes: [CONNECTION_PURPOSES[0], CONNECTION_PURPOSES[1]],
  matchReason: 'Hồ sơ sinh viên HUST của bạn',
};

export const DISCOVER_PROFILES: StudentProfile[] = [
  {
    id: 'quang-huy',
    name: 'Quang Huy',
    year: 'K68',
    university: HUST_UNIVERSITY_NAME,
    faculty: HUST_SCHOOLS[0],
    courses: ['ITSS2 (IT4549)', 'Tiếng Nhật chuyên ngành'],
    avatar: ASSETS.quangHuy,
    bio: 'Sinh viên SoICT K68 hay làm bài tập ở nhà D9, cuối tuần thích đi xem phim và ôn tiếng Nhật cùng bạn bè quanh khu Bách khoa.',
    interests: ['Xem phim', 'Âm nhạc', 'Lập trình', 'Học tiếng Nhật'],
    purposes: [CONNECTION_PURPOSES[0], CONNECTION_PURPOSES[1]],
    matchReason: 'Cùng học ở SoICT và chung nhiều sở thích giải trí, học tập',
    isSimulated: true,
  },
  {
    id: 'thao-linh',
    name: 'Thảo Linh',
    year: 'K68',
    university: HUST_UNIVERSITY_NAME,
    faculty: HUST_SCHOOLS[5],
    courses: ['Kinh tế học đại cương', 'Xác suất thống kê'],
    avatar: ASSETS.thaoLinh,
    bio: 'Thích chụp ảnh phim quanh sân C1 – Bách khoa, đọc sách và tìm quán cà phê yên tĩnh để học bài cùng bạn mới.',
    interests: ['Nhiếp ảnh', 'Đọc sách', 'Âm nhạc', 'Du lịch'],
    purposes: [CONNECTION_PURPOSES[3], CONNECTION_PURPOSES[4]],
    matchReason: 'Thích không khí học nhóm nhẹ nhàng và sự kiện sinh viên HUST',
    isSimulated: true,
  },
  {
    id: 'duc-minh',
    name: 'Đức Minh',
    year: 'K69',
    university: HUST_UNIVERSITY_NAME,
    faculty: HUST_SCHOOLS[2],
    courses: ['Giải tích 1', 'Vật lý đại cương 1'],
    avatar: ASSETS.ducMinh,
    bio: 'Sinh viên Trường Cơ khí thích đánh cầu lông ở sân khu ký túc xá, xem anime và tìm bạn ôn thi cuối kỳ cho có động lực.',
    interests: ['Cầu lông', 'Bóng đá', 'Anime', 'Game'],
    purposes: [CONNECTION_PURPOSES[2], CONNECTION_PURPOSES[1]],
    matchReason: 'Năng động, thích thể thao cuối tuần và tìm bạn học nhóm K69',
    isSimulated: true,
  },
];

export const CHALLENGE_PROMPTS: ChallengePrompt[] = [
  {
    id: 'prompt-1',
    category: 'Xem phim',
    question:
      'Gần đây có bộ phim hoặc series nào bạn xem xong mà vẫn nhớ mãi không?',
    relatedTags: ['Xem phim', 'Anime'],
    quickReplies: [
      'Mình vừa xem lại phim Ghibli, nhẹ nhàng lắm!',
      'Dạo này mình đang cày một bộ phim tâm lý rất cuốn.',
      'Mình đang tìm phim để xem cuối tuần, bạn gợi ý nhé!',
    ],
  },
  {
    id: 'prompt-2',
    category: 'Âm nhạc',
    question:
      'Khi ôn bài ở thư viện Tạ Quang Bửu hay chạy deadline, bạn thường mở thể loại nhạc nào?',
    relatedTags: ['Âm nhạc'],
    quickReplies: [
      'Mình hay bật lo-fi hoặc nhạc không lời để dễ tập trung.',
      'Mình nghe indie Việt nhẹ nhàng lúc viết code/làm bài.',
      'Tùy tâm trạng, hôm nào mệt thì mở nhạc acoustic chill.',
    ],
  },
  {
    id: 'prompt-3',
    category: 'Thể thao & Vận động',
    question:
      'Sau giờ học ở trường, bạn hay chọn môn thể thao hay hoạt động nào để xả stress?',
    relatedTags: ['Cầu lông', 'Bóng đá'],
    quickReplies: [
      'Cuối tuần mình hay đi đánh cầu lông với nhóm bạn.',
      'Mình thích đi bộ hoặc chạy nhẹ quanh công viên Thống Nhất.',
      'Mình mới tập chơi lại, chủ yếu vận động cho khỏe thôi!',
    ],
  },
  {
    id: 'prompt-4',
    category: 'Lập trình & Công nghệ',
    question:
      'Trong các dự án hoặc bài lab gần đây, phần nào khiến bạn thấy thú vị nhất?',
    relatedTags: ['Lập trình', 'Game'],
    quickReplies: [
      'Lúc fix xong bug khó sau cả buổi tối, cảm giác rất đã!',
      'Mình thích làm giao diện và trải nghiệm người dùng.',
      'Mình đang học dần, thích làm việc nhóm để học hỏi thêm.',
    ],
  },
  {
    id: 'prompt-5',
    category: 'Học ngoại ngữ',
    question:
      'Bạn có mẹo nhỏ nào giúp duy trì thói quen học ngoại ngữ đều đặn mỗi tuần không?',
    relatedTags: ['Học tiếng Nhật', 'Đọc sách'],
    quickReplies: [
      'Mình học qua video ngắn hoặc anime mỗi ngày 15 phút.',
      'Có bạn nhắc bài hoặc học nhóm cùng nhau dễ duy trì hơn hẳn.',
      'Mình hay dùng flashcard lúc chờ xe bus hoặc giờ nghỉ.',
    ],
  },
  {
    id: 'prompt-6',
    category: 'Nhiếp ảnh & Góc đẹp HUST',
    question:
      'Trong khuôn viên Bách khoa có góc nào hoặc khung giờ nào bạn thấy đẹp và chill nhất?',
    relatedTags: ['Nhiếp ảnh', 'Du lịch'],
    quickReplies: [
      'Buổi chiều nắng xiên qua sân C1 và hàng cây đẹp lắm!',
      'Góc nhìn từ tầng cao thư viện Tạ Quang Bửu rất yên bình.',
      'Mình thích dạo quanh cổng Parabol vào cuối chiều.',
    ],
  },
  {
    id: 'prompt-7',
    category: 'Đọc sách & Thư giãn',
    question:
      'Nếu có một buổi chiều rảnh hoàn toàn không deadline, bạn sẽ dành thời gian làm gì?',
    relatedTags: ['Đọc sách', 'Du lịch', 'Xem phim'],
    quickReplies: [
      'Ngồi một quán cà phê yên tĩnh đọc sách hoặc nghe nhạc.',
      'Rủ vài người bạn đi ăn vặt quanh ngõ Tự Do rồi xem phim.',
      'Ngủ bù một giấc thật sâu rồi đi dạo phố!',
    ],
  },
  {
    id: 'prompt-8',
    category: 'Đời sống sinh viên HUST',
    question:
      'Quán ăn hoặc quán cà phê học bài ruột của bạn quanh khu Bách khoa là ở đâu?',
    relatedTags: ['Âm nhạc', 'Đọc sách', 'Game'],
    quickReplies: [
      'Mình hay ngồi học ở khu Tạ Quang Bửu, tiện ghé trà đá luôn.',
      'Ngõ Tự Do có mấy quán ăn trưa ngon và hợp túi tiền sinh viên.',
      'Mình vẫn đang khám phá thêm quán mới, bạn có chỗ nào hay không?',
    ],
  },
  {
    id: 'prompt-9',
    category: 'Môn học chung HUST',
    question:
      'Kỳ này có môn học nào ở HUST khiến bạn thấy thú vị nhất hoặc "khoai" nhất, và bạn thường ôn theo cách nào?',
    relatedTags: [
      'ITSS2 (IT4549)',
      'Cấu trúc dữ liệu & Giải thuật',
      'Giải tích 1',
      'Lập trình',
    ],
    quickReplies: [
      'Mình hay gom đề các kỳ trước rồi ôn chung với nhóm bạn.',
      'Phần bài tập lớn hơi nhiều nhưng làm cùng nhóm sẽ đỡ áp lực hơn.',
      'Mình đang tìm bạn cùng môn để trao đổi bài và nhắc deadline!',
    ],
  },
];

export const INITIAL_FEED_POSTS: FeedPost[] = [
  {
    id: 'post-demo-1',
    authorId: 'quang-huy',
    authorName: 'Quang Huy',
    authorAvatar: ASSETS.quangHuy,
    authorMeta: 'K68 · SoICT · HUST',
    content:
      'Chiều thứ Năm mình định ngồi ôn bài ITSS2 và luyện đề tiếng Nhật ở tầng 3 thư viện Tạ Quang Bửu. Có bạn HUST nào muốn ngồi học nhóm nhẹ nhàng cho có động lực không?',
    tag: 'Học nhóm',
    timeAgo: '25 phút trước',
    interestCount: 5,
    interestedByMe: false,
    comments: [
      {
        id: 'cmt-demo-1',
        authorId: 'thao-linh',
        authorName: 'Thảo Linh',
        authorAvatar: ASSETS.thaoLinh,
        text: 'Tầng 3 TQB chiều thứ Năm khá thoáng đó, chúc nhóm ôn tập hiệu quả nha!',
        timeAgo: '15 phút trước',
      },
    ],
  },
  {
    id: 'post-demo-2',
    authorId: 'duc-minh',
    authorName: 'Đức Minh',
    authorAvatar: ASSETS.ducMinh,
    authorMeta: 'K69 · Trường Cơ khí · HUST',
    content:
      'Tối thứ Sáu tuần này nhóm mình thiếu 2 bạn đánh cầu lông giao lưu gần khu ký túc xá Bách khoa. Trình độ cơ bản, chủ yếu vận động vui vẻ và làm quen bạn mới!',
    tag: 'Cầu lông',
    timeAgo: '1 giờ trước',
    interestCount: 8,
    interestedByMe: false,
    comments: [
      {
        id: 'cmt-demo-2',
        authorId: 'quang-huy',
        authorName: 'Quang Huy',
        authorAvatar: ASSETS.quangHuy,
        text: 'Cho mình hỏi khoảng mấy giờ đánh vậy Minh?',
        timeAgo: '40 phút trước',
      },
    ],
  },
  {
    id: 'post-demo-3',
    authorId: 'thao-linh',
    authorName: 'Thảo Linh',
    authorAvatar: ASSETS.thaoLinh,
    authorMeta: 'K68 · Trường Kinh tế · HUST',
    content:
      'Sáng Chủ nhật nắng đẹp, có bạn Bách khoa nào thích đi dạo chụp ảnh quanh sân C1 và ngồi cà phê đọc sách không? Nhóm nhỏ 3–4 bạn đi cho thoải mái nhé.',
    tag: 'Nhiếp ảnh',
    timeAgo: '3 giờ trước',
    interestCount: 6,
    interestedByMe: false,
    comments: [],
  },
];

export const INITIAL_SHARED_SPACES: SharedSpace[] = [
  {
    id: 'space-photo',
    name: 'Góc Ảnh & Cà Phê Bách Khoa',
    originEvent: 'Workshop Nhiếp ảnh sinh viên HUST',
    description:
      'Không gian kết nối nhẹ nhàng cho các bạn thích chụp ảnh khuôn viên trường và chia sẻ khoảnh khắc cuối tuần.',
    inviteCode: 'HUST-PHOTO26',
    coverAvatar: ASSETS.thaoLinh,
    memberCount: 3,
    members: [
      {
        id: 'me',
        name: 'Minh Anh',
        avatar: ASSETS.minhAnh,
        role: 'Thành viên',
      },
      {
        id: 'thao-linh',
        name: 'Thảo Linh',
        avatar: ASSETS.thaoLinh,
        role: 'Người tạo nhóm',
      },
      {
        id: 'quang-huy',
        name: 'Quang Huy',
        avatar: ASSETS.quangHuy,
        role: 'Thành viên',
      },
    ],
    moments: [
      {
        id: 'moment-1',
        authorId: 'thao-linh',
        authorName: 'Thảo Linh',
        authorAvatar: ASSETS.thaoLinh,
        statusTitle: 'Hôm nay mình vui',
        note: 'Nắng chiều qua hàng cây trước nhà C1 đẹp quá, vừa kịp chụp mấy tấm kỷ niệm.',
        timeAgo: '45 phút trước',
        reactions: [
          { label: 'Hay quá!', count: 2, reactedByMe: false },
          { label: 'Đồng cảm', count: 1, reactedByMe: false },
        ],
      },
      {
        id: 'moment-2',
        authorId: 'quang-huy',
        authorName: 'Quang Huy',
        authorAvatar: ASSETS.quangHuy,
        statusTitle: 'Vừa hoàn thành một mục tiêu',
        note: 'Vừa nộp xong bài lab ITSS2 trước hạn 2 tiếng, thở phào nhẹ nhõm!',
        timeAgo: '2 giờ trước',
        reactions: [
          { label: 'Cố lên!', count: 2, reactedByMe: false },
          { label: 'Mình cũng vậy', count: 1, reactedByMe: false },
        ],
      },
    ],
  },
  {
    id: 'space-itss2',
    name: 'Nhóm Học ITSS2 & SoICT',
    originEvent: 'Lớp học phần ITSS2 (IT4549)',
    description:
      'Giữ liên lạc nhẹ nhàng sau giờ học, check-in tiến độ ôn bài mà không cần nhắn tin liên tục.',
    inviteCode: 'HUST-ITSS2',
    coverAvatar: ASSETS.quangHuy,
    memberCount: 2,
    members: [
      {
        id: 'me',
        name: 'Minh Anh',
        avatar: ASSETS.minhAnh,
        role: 'Thành viên',
      },
      {
        id: 'quang-huy',
        name: 'Quang Huy',
        avatar: ASSETS.quangHuy,
        role: 'Nhóm trưởng',
      },
    ],
    moments: [
      {
        id: 'moment-3',
        authorId: 'quang-huy',
        authorName: 'Quang Huy',
        authorAvatar: ASSETS.quangHuy,
        statusTitle: 'Đang nghe nhạc',
        note: 'Đang ngồi tầng 4 thư viện Tạ Quang Bửu tổng hợp slide thuyết trình.',
        timeAgo: '1 giờ trước',
        reactions: [{ label: 'Cố lên!', count: 1, reactedByMe: false }],
      },
    ],
  },
];
