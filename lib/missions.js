'use strict';

/**
 * The initial mission pool from the Happiness Project proposal,
 * with the English and Chinese wording kept side by side.
 *
 * Category keys:
 *   social   — Social Connection / 社交连接
 *   personal — Personal Happiness / 个人幸福
 *   kindness — Kindness / 善意行动
 *   ssr      — Hidden Missions / 隐藏任务
 */
const SEED_MISSIONS = [
  // ── Social Connection ────────────────────────────────────────────────
  {
    id: 'social-01',
    category: 'social',
    en: 'Recommend a song you have been enjoying recently to a friend.',
    zh: '向朋友推荐一首最近很喜欢的音乐。',
  },
  {
    id: 'social-02',
    category: 'social',
    en: "Like a friend's WeChat Moments post and give them a genuine compliment.",
    zh: '给朋友的朋友圈点赞并表达赞美。',
  },
  {
    id: 'social-03',
    category: 'social',
    en: 'Join the group chat of a club or activity that interests you from a school poster.',
    zh: '加入一个感兴趣的海报活动或社团群聊。',
  },
  {
    id: 'social-04',
    category: 'social',
    en: 'Say good morning to your homeroom teacher during morning registration.',
    zh: '早点名时向班主任说早安。',
  },
  {
    id: 'social-05',
    category: 'social',
    en: "Introduce Today's Mission to a friend.",
    zh: "向朋友分享 Today's Mission。",
  },
  {
    id: 'social-06',
    category: 'social',
    en: 'Give a warm greeting to a teacher you know when you pass them.',
    zh: '跟认识的老师偶遇时打个热情的招呼。',
  },
  {
    id: 'social-07',
    category: 'social',
    en: 'Share something that happened recently with someone — a parent, a friend, or even an AI.',
    zh: '跟任何对象（父母、朋友，甚至 AI）分享一次最近发生的事情。',
  },
  {
    id: 'social-08',
    category: 'social',
    en: 'Smile at the first person who speaks to you today.',
    zh: '给今天第一个和你说话的人回应微笑。',
  },
  {
    id: 'social-09',
    category: 'social',
    en: "Find another Today's Mission participant and give a word of encouragement.",
    zh: "找出另一个也在做 Today's Mission 的同学并说声加油。",
  },
  {
    id: 'social-10',
    category: 'social',
    en: 'Randomly select an emoji on WeChat and find a natural way to use it in a conversation.',
    zh: '在微信中随机点一个 emoji，并在聊天中装作自然地发出去。',
  },

  // ── Personal Happiness ───────────────────────────────────────────────
  {
    id: 'personal-01',
    category: 'personal',
    en: "Take a photo of today's sunset.",
    zh: '拍摄今天的日落。',
  },
  {
    id: 'personal-02',
    category: 'personal',
    en: 'Take a walk or jog around the fifth-floor running track after school.',
    zh: '放学后去五楼跑道上转转或慢跑。',
  },
  {
    id: 'personal-03',
    category: 'personal',
    en: "Solve a little calculus challenge: If f(x) = x^x, x > 0, find f'(x).",
    zh: '解一道微积分小题：若 f(x) = x^x，x > 0，求 f\'(x)。',
  },
  {
    id: 'personal-04',
    category: 'personal',
    en: 'Follow the school broadcast and complete a session of eye exercises.',
    zh: '跟着广播做一次眼保健操。',
  },
  {
    id: 'personal-05',
    category: 'personal',
    en: 'Go to bed 30 minutes earlier than usual.',
    zh: '比往常早睡半小时。',
  },
  {
    id: 'personal-06',
    category: 'personal',
    en: "Challenge yourself to answer a teacher's question in class.",
    zh: '大胆回答一次课上老师的问题。',
  },
  {
    id: 'personal-07',
    category: 'personal',
    en: 'Visit the library and see what has changed recently.',
    zh: '去看看图书馆最近有什么变化。',
  },
  {
    id: 'personal-08',
    category: 'personal',
    en: 'Watch a video about a completely unfamiliar topic on Bilibili, Douyin or YouTube.',
    zh: '在 B 站、抖音或 YouTube 看一个你从来没了解过领域的视频。',
  },
  {
    id: 'personal-09',
    category: 'personal',
    en: 'Create a short playlist of your current favourite songs.',
    zh: '整理一份最近最喜欢听的小歌单。',
  },
  {
    id: 'personal-10',
    category: 'personal',
    en: 'Try going to the cafeteria ten minutes later to avoid the rush, if your schedule allows.',
    zh: '如果时间允许，试试晚十分钟去食堂避开高峰期。',
  },
  {
    id: 'personal-11',
    category: 'personal',
    en: 'Organize your desk compartment or locker.',
    zh: '整理一下自己的桌肚或 locker。',
  },
  {
    id: 'personal-12',
    category: 'personal',
    en: 'Organize your computer desktop.',
    zh: '整理一下自己的电脑桌面。',
  },
  {
    id: 'personal-13',
    category: 'personal',
    en: "Spend one minute observing today's clouds.",
    zh: '用一分钟观察今天的云。',
  },
  {
    id: 'personal-14',
    category: 'personal',
    en: 'Find three colors you like around the school campus.',
    zh: '在校园里寻找三个你喜欢的颜色。',
  },
  {
    id: 'personal-15',
    category: 'personal',
    en: 'Find a song you were enjoying around this time last year.',
    zh: '去音乐软件找一首去年此时最喜欢听的音乐。',
  },
  {
    id: 'personal-16',
    category: 'personal',
    en: 'Write down one thing you are looking forward to this week.',
    zh: '写下一件这周最期待的事情。',
  },
  {
    id: 'personal-17',
    category: 'personal',
    en: 'Randomly open a book in the library and read one page.',
    zh: '在图书馆随机翻开一本书，阅读其中一页。',
  },

  // ── Kindness ─────────────────────────────────────────────────────────
  {
    id: 'kindness-01',
    category: 'kindness',
    en: 'Thank a cafeteria staff member when receiving your meal.',
    zh: '拿饭时向食堂叔叔阿姨说声谢谢。',
  },
  {
    id: 'kindness-02',
    category: 'kindness',
    en: 'Pick up a piece of litter and put it in the bin, if safe to do so.',
    zh: '在安全的情况下，帮忙捡起并扔掉一次身边发现的垃圾。',
  },
  {
    id: 'kindness-03',
    category: 'kindness',
    en: 'Bring an extra snack for a friend when collecting snacks on the second or fourth floor, if permitted.',
    zh: '在允许的情况下，去二楼或四楼拿点心时帮朋友带一份。',
  },
  {
    id: 'kindness-04',
    category: 'kindness',
    en: 'Before leaving your seat, check for forgotten belongings and make sure you have left no rubbish behind.',
    zh: '离开座位时多检查一遍有没有落下物品或留下垃圾。',
  },
  {
    id: 'kindness-05',
    category: 'kindness',
    en: 'When entering a building, check whether someone behind you needs the door held open.',
    zh: '进门时关注一下身后的人是否需要扶门。',
  },

  // ── Hidden Missions (SSR) ────────────────────────────────────────────
  {
    id: 'ssr-01',
    category: 'ssr',
    en: 'The Butterfly Effect: Start a small act of kindness and invite the receiver to pass it on to someone else.',
    zh: '蝴蝶效应：发起一个小小的善举，并邀请接受善意的人将它继续传递下去。',
  },
  {
    id: 'ssr-02',
    category: 'ssr',
    en: 'The Unsung Hero: Express your appreciation to someone at school whose contributions are often overlooked.',
    zh: '无名英雄：向一位在校园中默默付出、却很少受到关注的人表达感谢。',
  },
  {
    id: 'ssr-03',
    category: 'ssr',
    en: "The Unexpected Party: Invite two or more willing friends to complete their Today's Mission together.",
    zh: "意外组队：邀请两位或更多自愿参与的朋友，共同完成他们的 Today's Mission。",
  },
];

const CATEGORIES = ['social', 'personal', 'kindness'];
const ALL_CATEGORIES = [...CATEGORIES, 'ssr'];

module.exports = { SEED_MISSIONS, CATEGORIES, ALL_CATEGORIES };
