'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { tally } = require('../src/voting');
const { parseCsv, normalise, toCsv } = require('../src/importers');
const ics = require('../src/ics');

const ballots = (list) => list.flatMap((b, u) => b.map((opt, i) => ({ user_id: u + 1, option_id: opt, rank: i + 1 })));

test('ranked choice: majority on first round', () => {
  const r = tally('ranked', [1, 2, 3], ballots([[1], [1], [1], [2], [3]]));
  assert.deepEqual(r.winners, [1]);
  assert.equal(r.rounds.length, 1);
});

test('ranked choice: votes transfer after elimination', () => {
  // 1 leads first round 3-2-2 but 3's voters prefer 2 → 2 wins 4-3.
  const r = tally('ranked', [1, 2, 3], ballots([[1, 2], [1], [1], [2, 1], [2], [3, 2], [3, 2]]));
  assert.deepEqual(r.winners, [2]);
  assert.equal(r.rounds.length, 2);
  assert.deepEqual(r.rounds[0].eliminated, [3]);
});

test('ranked choice: true tie reported as tie', () => {
  const r = tally('ranked', [1, 2], ballots([[1], [2]]));
  assert.deepEqual(r.winners.sort(), [1, 2]);
});

test('ranked choice: no votes', () => {
  assert.deepEqual(tally('ranked', [1, 2], []).winners, []);
});

test('approval voting counts every tick', () => {
  const r = tally('approval', [1, 2, 3], ballots([[1, 2], [2, 3], [2]]));
  assert.deepEqual(r.winners, [2]);
  assert.equal(r.counts[2], 3);
});

test('CSV parser handles quotes, commas and newlines', () => {
  const rows = parseCsv('Title,Author\n"Hello, World","A ""B"" C"\n"Multi\nline",X\n');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].Title, 'Hello, World');
  assert.equal(rows[0].Author, 'A "B" C');
  assert.equal(rows[1].Title, 'Multi\nline');
});

test('Goodreads export is understood', () => {
  const csv = 'Book Id,Title,Author,Additional Authors,ISBN,ISBN13,My Rating,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Exclusive Shelf,My Review\n' +
    '1,Normal People,Sally Rooney,,="0571334652",="9780571334650",4,273,2018,2018,2023/03/04,2023/01/01,read,Loved it<br/>so much\n' +
    '2,Piranesi,Susanna Clarke,,="",="",0,,2020,2020,,2023/02/02,to-read,\n';
  const { format, entries } = normalise(csv);
  assert.equal(format, 'goodreads');
  assert.equal(entries.length, 2);
  assert.equal(entries[0].isbn, '9780571334650');
  assert.equal(entries[0].rating, 4);
  assert.equal(entries[0].status, 'read');
  assert.equal(entries[0].finishedAt, '2023-03-04');
  assert.equal(entries[0].review, 'Loved it\nso much');
  assert.equal(entries[1].status, 'want');
  assert.equal(entries[1].rating, null);
});

test('StoryGraph export is understood, including moods', () => {
  const csv = 'Title,Authors,Contributors,ISBN/UID,Format,Read Status,Date Added,Last Date Read,Dates Read,Read Count,Moods,Pace,Star Rating,Review,Content Warnings\n' +
    'Circe,Madeline Miller,,9780316556347,paperback,read,2024/01/02,2024/02/03,2024/01/05-2024/02/03,1,"emotional, reflective",medium,4.5,Great,"death, violence"\n';
  const { format, entries } = normalise(csv);
  assert.equal(format, 'storygraph');
  assert.equal(entries[0].rating, 4.5);
  assert.deepEqual(entries[0].moods, ['emotional', 'reflective']);
  assert.equal(entries[0].pace, 'medium');
  assert.deepEqual(entries[0].warnings, ['death', 'violence']);
});

test('generic CSV and round-trip export', () => {
  const { format, entries } = normalise('title,author,rating\nDune,Frank Herbert,5\n');
  assert.equal(format, 'generic');
  assert.equal(entries[0].authors, 'Frank Herbert');
  const out = toCsv([{ Title: 'A, B', Note: 'say "hi"' }]);
  assert.equal(out, 'Title,Note\r\n"A, B","say ""hi"""\r\n');
});

test('unknown CSV is rejected', () => {
  assert.equal(normalise('foo,bar\n1,2\n').format, 'unknown');
});

test('ics output is valid-ish and escapes text', () => {
  const out = ics.calendar('Club', [{ id: 7, club_id: 1, title: 'Talk; about, books', starts_at: '2026-01-05T19:00:00.000Z', duration_min: 60, location: 'Room 1', notes: '', video_url: '' }], 'http://x');
  assert.match(out, /BEGIN:VCALENDAR/);
  assert.match(out, /DTSTART:20260105T190000Z/);
  assert.match(out, /DTEND:20260105T200000Z/);
  assert.match(out, /Talk\\; about\\, books/);
});
