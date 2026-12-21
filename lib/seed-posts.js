'use strict';

/**
 * Quiet example moments shown on the community board until real posts arrive.
 * All of them are marked with is_example = 1 and can be removed in the admin.
 */
const SEED_POSTS = [
  {
    id: 'example-sunset',
    missionId: 'personal-01',
    text: '原来五楼的日落这么好看。平时放学总是急着回家，今天第一次在这里待了十分钟。',
    image: '/assets/seed-sunset.svg',
    date: '2026-12-16',
    createdAt: '2026-12-16T09:20:00.000Z',
  },
  {
    id: 'example-playlist',
    missionId: 'social-01',
    text: "I sent my deskmate a song I've had on repeat all week. She sent back a whole playlist and we spent lunch comparing favourite lyrics. I think we've talked more this week than all term.",
    image: '/assets/seed-playlist.svg',
    date: '2026-12-15',
    createdAt: '2026-12-15T04:45:00.000Z',
  },
  {
    id: 'example-unsung-hero',
    missionId: 'ssr-02',
    text: 'I finally thanked the caretaker who always helps fix our classroom chairs. He laughed and said nobody had noticed before, then asked me how my exams were going.',
    image: null,
    date: '2026-12-14',
    createdAt: '2026-12-14T08:10:00.000Z',
  },
  {
    id: 'example-door',
    missionId: 'kindness-05',
    text: '帮一位抱着厚厚一摞书的老师扶住了门。她松了口气，还认真地说了谢谢。',
    image: null,
    date: '2026-12-13',
    createdAt: '2026-12-13T02:30:00.000Z',
  },
];

module.exports = { SEED_POSTS };
