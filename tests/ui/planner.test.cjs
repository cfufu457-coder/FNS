'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const planner = require('../../assets/planner-core.js');
const ref = new Date(2026,4,7,9,0);
const read = text => planner.deadlineDates(text, ref).map(({date,time}) => [date,time]);

test('Russian order date is not a deadline, including glued «от»', () => {
  assert.deepEqual(planner.deadlineDates('заказ от07.05.26 дедлайн 08.05.26', ref),
    [{date:'2026-05-08', time:null, source:'дедлайн 08.05.26'}]);
  assert.deepEqual(read('Заказ № 17 от 07.05.2026. Срок сдачи: 8 мая, 17:30'), [['2026-05-08','17:30']]);
  assert.deepEqual(read('договор от 08.05.2026, заявка от 09.05.2026'), []);
  assert.deepEqual(read('Дата: 07.05.26, дедлайн: 08.05.26'), [['2026-05-08',null]]);
});
test('ISO/Russian/English dates, fragments, multiple independent dates', () => {
  assert.deepEqual(read('дедлайн 2026-05-10T12:15'), [['2026-05-10','12:15']]);
  assert.deepEqual(read('Курсовую сдать до 9 мая в 19:45.'), [['2026-05-09','19:45']]);
  assert.deepEqual(read('due May 8, 2026 at 17:00'), [['2026-05-08','17:00']]);
  assert.deepEqual(read('08.05.26 — дедлайн'), [['2026-05-08',null]]);
  assert.deepEqual(read('submit by 8 May 2026 at 12:00; due on 09/05/2026 at 11:00'),
    [['2026-05-08','12:00'],['2026-05-09','11:00']]);
  assert.deepEqual(read('Дедлайн до 17:30 07.05.26'), [['2026-05-07','17:30']]);
  assert.deepEqual(read('срок сдачи завтра в 12:00; дедлайн сегодня; сдать послезавтра'),
    [['2026-05-08','12:00'],['2026-05-07',null],['2026-05-09',null]]);
  assert.deepEqual(read('дедлайн 08.05, дедлайн 08.05'), [['2026-05-08',null]]);
  assert.deepEqual(read('дедлайн08.05.26'), [['2026-05-08',null]]);
});
test('date ranges, replacements, negations, and invalid input', () => {
  assert.deepEqual(read('срок с 01.05.2026 до 03.05.2026'), [['2026-05-03',null]]);
  assert.deepEqual(read('дедлайн 07.05 перенесён на 08.05'), [['2026-05-08',null]]);
  assert.deepEqual(read('дедлайн 31.02.2026; дедлайн 29.02.26; срок 29.02.28'),
    [['2028-02-29',null]]);
  for (const s of ['не дедлайн 03.05.2026', 'без дедлайна 03.05.2026',
    'дедлайн 07.05.26 отменён', 'Дедлайн без даты, заказ от 7 мая.',
    'встреча 2026-03-05', 'не позднее? 7 мая', 'дедлайн 10:45', '08.05.26']) {
    assert.deepEqual(read(s), [], s);
  }
  assert.deepEqual(read('сдать не позднее 7 мая'), [['2026-05-07',null]]);
  assert.deepEqual(read('дедлайн 07.05.26, 17:30'), [['2026-05-07','17:30']]);
});
test('civil date/time validation, including a spring-forward gap', () => {
  const prev = process.env.TZ;
  process.env.TZ = 'America/New_York';
  try {
    assert.equal(planner.dueAt('2026-03-08','02:30'), NaN);
    assert.equal(planner.dueAt('2026-03-08','03:30'), Date.UTC(2026,2,8,7,30));
    assert.equal(planner.dueAt('2026-05-08',null), Date.UTC(2026,4,8,13,0));
    assert.equal(planner.dueAt('2026-05-08','24:00'), NaN);
    assert.equal(planner.dueAt('2026-02-29','09:00'), NaN);
    process.env.TZ = 'Pacific/Apia';
    assert.equal(planner.dueAt('2011-12-30','09:00'), NaN);
    assert.equal(planner.readDateUtc('2011-12-30')?.toISOString(),'2011-12-30T12:00:00.000Z');
  } finally { if (prev === undefined) delete process.env.TZ; else process.env.TZ = prev; }
});
test('schema and label use bounded typed input; link orphans survive as standalone deadlines', () => {
  const item = {id:'p-1',kind:'deadline',date:'2026-05-08',time:null,dueAt:1778230800000,
    label:'​Мой срок',enabled:false,boardId:'b1',noteId:'n1',done:false};
  assert.deepEqual(planner.clean(null),{items:[]});
  assert.deepEqual(planner.clean({items:[item]},[{id:'b1',notes:[{id:'n1'}]}]),{items:[item]});
  assert.deepEqual(planner.clean({items:[item]},[]),{items:[{...item,boardId:null,noteId:null}]});
  for (const broken of [
    {items:[item,item]},
    {items:[{...item,id:'../calendar'}]},
    {items:[{...item,kind:'exec'}]},
    {items:[{...item,enabled:'true'}]},
    {items:[{...item,kind:'alarm'}]},
    {items:[{...item,dueAt:Infinity}]},
    {items:[{...item,date:'2026-04-31'}]},
    {items:[{...item,label:' '} ]},
    {items:[{...item,label:'💜'.repeat(121)}]},
    {items:new Array(planner.MAX_ITEMS+1)}
  ]) assert.throws(() => planner.clean(broken), /Invalid FNS planner data/);
  assert.equal(planner.labelText('abc\n\tright\u202E'),'abc right');
});
test('bounded recognition cost leaves long notes and imported documents responsive', () => {
  const dense = 'Номер: 07.05.26. Дедлайн обсуждается. '.repeat(2_000);
  const got = planner.deadlineDates(dense, ref);
  assert.ok(got.length <= 24);
  assert.deepEqual(read('x'.repeat(33_000) + 'дедлайн 08.05.26'),[]);
});
test('range and moved deadlines suggest only the actual endpoint', () => {
  for (const text of [
    'срок с 07.05.26 по 09.05.26',
    'Срок сдачи с 7 мая по 9 мая включительно',
    'deadline from May 7, 2026 until May 9, 2026',
    'due from May 7 to May 9',
    'дедлайн перенесли с 07.05.26 на 09.05.26',
    'срок переносится с 07.05.26 на 09.05.26',
    'deadline rescheduled from May 7 to May 9',
    'deadline moved from May 7 to May 9',
    'дедлайн 09.05.26 не отменили',
    'deadline May 9 not cancelled',
  ]) assert.deepEqual(read(text), [['2026-05-09', null]], text);
  assert.deepEqual(read('срок с 7 мая в 10:00 по 9 мая в 17:00'), [['2026-05-09', '17:00']]);
  for (const text of [
    'нет дедлайна 03.05', 'срок 07.05.26 отменили', 'заказ от 07.05.26 по 09.05.26',
    'праздники с 07.05.26 по 09.05.26', 'не дедлайн с 07.05.26 по 09.05.26',
    'нет дедлайна с 07.05.26 до 09.05.26', 'срок с 07.05.26 по ...',
    'праздники с 07.05.26 до 09.05.26', 'срок с 07.05.26 по 31.02.26',
    'meeting moved from May 7 to May 9', 'отмена заказа от 07.05.26',
  ]) assert.deepEqual(read(text), [], text);
});
