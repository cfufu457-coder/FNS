const assert = require('node:assert/strict');
const {test} = require('node:test');
const {civil,dayNumber,elapsed,nextVariant,russianDays} = require('../../assets/onboarding.js');

test('civil visits count calendar days, including leap day and DST boundaries', () => {
  assert.equal(civil(new Date(2026,0,3,23,59)),'2026-01-03');
  assert.equal(elapsed('2024-02-28','2024-03-01'),2);
  assert.equal(elapsed('2026-03-07','2026-03-09'),2);
  assert.equal(elapsed('2026-10-24','2026-10-26'),2);
  assert.equal(elapsed('2026-12-16','2026-12-16'),0);
});

test('missing, future and rolled over dates never produce a claimed gap', () => {
  assert.equal(elapsed(undefined,'2026-12-16'),null);
  assert.equal(elapsed('2026-12-17','2026-12-16'),null);
  assert.equal(dayNumber('2026-02-29'),null);
  assert.equal(dayNumber('2026-2-3'),null);
  assert.equal(dayNumber('2026-01-01T04:30:01Z'),null);
});

test('successive genuine launches choose different natural variants', () => {
  let index=nextVariant(undefined,'2026-12-16');
  const seen=new Set([index]);
  for(let i=0;i<2;++i){index=nextVariant(index,'2026-12-16');seen.add(index);}
  assert.deepEqual([...seen].sort(),[0,1,2]);
});

test('Russian day declensions remain accurate for long gaps', () => {
  for(const [n,answer] of [[1,'1 день'],[2,'2 дня'],[5,'5 дней'],[11,'11 дней'],
    [14,'14 дней'],[21,'21 день'],[24,'24 дня'],[111,'111 дней']]){
    assert.equal(russianDays(n),answer);
  }
});
