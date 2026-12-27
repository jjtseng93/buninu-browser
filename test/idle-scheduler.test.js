import { expect, test } from 'bun:test';
import { createIdleCallbacks, runPriorityIdleCallbacks } from '../lib/renderer/idle-callbacks.js';
import { createTimers } from '../lib/renderer/timers.js';

function fixture(options = {}) {
  let time = 0, id = 0;
  const tasks = new Map(), errors = [];
  const clock = {
    now: () => time,
    consume: ms => { time += ms; },
    setTimer(callback, delay) {
      const handle = ++id;
      tasks.set(handle, { callback, at: time + Math.max(1, delay) });
      return handle;
    },
    clearTimer: handle => tasks.delete(handle),
    fire(handle, at) {
      const task = tasks.get(handle);
      tasks.delete(handle);
      time = at;
      task.callback();
    },
    run() {
      let iterations = 0;
      while (tasks.size) {
        if (++iterations > 1000) throw new Error('Idle scheduler did not finish');
        const [handle, task] = [...tasks].sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        tasks.delete(handle);
        time = Math.max(time, task.at);
        task.callback();
      }
    },
  };
  const idle = createIdleCallbacks({ ...clock, ...options, invoke(callback, deadline) {
    try { callback(deadline); } catch (error) { errors.push(error.message); }
  } });
  return { clock, idle, tasks, errors };
}

test('a burst of cooperative idle work gives an already due timer a turn', () => {
  const { clock, idle, tasks } = fixture();
  let completed = 0, timer;
  for (let i = 0; i < 16; i++) idle.request(i, deadline => {
    expect(deadline.didTimeout).toBe(false);
    clock.consume(deadline.timeRemaining());
    expect(deadline.timeRemaining()).toBe(0);
    completed++;
  }, 0);
  clock.setTimer(() => { timer = { at: clock.now(), completed }; }, 20);
  // Sixteen requests share one dispatch task; they are not sixteen overdue timers.
  expect(tasks.size).toBe(2);
  clock.run();
  expect(timer).toEqual({ at: 22, completed: 2 });
  expect(completed).toBe(16);
  expect(tasks.size).toBe(0);
});

// Keep the first ordinary idle task pending outside the runnable timer queue,
// as when the host can process timeout tasks but has not granted idle time.
function holdInitialIdle(tasks) {
  const entry = [...tasks].find(([, task]) => task.at === 1);
  expect(entry).toBeDefined();
  tasks.delete(entry[0]);
}

test('a fractional early timeout wake cannot let a later deadline overtake it', () => {
  const {clock,idle,tasks}=fixture(), seen=[];
  idle.request(1,d=>seen.push([1,d.didTimeout,d.timeRemaining()]),50);
  holdInitialIdle(tasks);
  const first=[...tasks.keys()][0];
  clock.consume(.25);
  idle.request(2,d=>seen.push([2,d.didTimeout,d.timeRemaining()]),50);
  clock.fire(first,49.9);
  expect(seen).toEqual([]);
  clock.run();
  expect(seen).toEqual([[1,true,0],[2,true,0]]);
  expect(tasks.size).toBe(0);
});

test('late equal-deadline callbacks retain registration order and yield after each delivery', () => {
  const {clock,idle,tasks}=fixture(), seen=[];
  for(let i=0;i<80;i++)idle.request(i,d=>{
    expect(d.didTimeout).toBeTrue();expect(d.timeRemaining()).toBe(0);seen.push(i);
  },50);
  // One idle dispatch and one expiration task, independent of burst size.
  expect(tasks.size).toBe(2);
  holdInitialIdle(tasks);
  clock.fire([...tasks.keys()][0],75);
  expect(seen).toEqual([0]);
  let atOrdinaryTimer;
  clock.setTimer(()=>{atOrdinaryTimer=seen.length;},1);
  clock.run();
  expect(atOrdinaryTimer).toBeLessThan(80);
  expect(seen).toEqual(Array.from({length:80},(_,i)=>i));
  expect(tasks.size).toBe(0);
});

test('timeout cancellation and shorter requests replace only the earliest timer', () => {
  const {clock,idle,tasks}=fixture(), seen=[];
  idle.request(1,()=>seen.push(1),50);holdInitialIdle(tasks);
  idle.request(2,()=>seen.push(2),10);
  idle.request(3,()=>seen.push(3),30);
  expect([...tasks.values()].map(t=>t.at)).toEqual([10]);
  idle.cancel(2);expect([...tasks.values()].map(t=>t.at)).toEqual([30]);
  idle.cancel(3);expect([...tasks.values()].map(t=>t.at)).toEqual([50]);
  idle.request(4,()=>seen.push(4),20);
  clock.run();
  expect(seen).toEqual([4,1]);expect(tasks.size).toBe(0);
});

test('an idle task becoming runnable late honors the same earliest expired deadline', () => {
  const {clock,idle,tasks}=fixture(), seen=[];
  idle.request(1,d=>seen.push([1,d.didTimeout]),100);
  idle.request(2,d=>seen.push([2,d.didTimeout]),1);
  clock.consume(200);
  clock.run();
  expect(seen).toEqual([[2,true],[1,true]]);expect(tasks.size).toBe(0);
});

test('timeout callbacks may cancel, register and dispose without retained or duplicate delivery', () => {
  const {clock,idle,tasks}=fixture(), seen=[];
  idle.request(1,()=>{
    seen.push(1);idle.cancel(2);
    idle.request(4,d=>{seen.push(4);expect(d.didTimeout).toBeTrue();idle.dispose();},1);
  },5);
  holdInitialIdle(tasks);
  idle.request(2,()=>seen.push(2),6);
  idle.request(3,()=>seen.push(3),6);
  idle.request(5,()=>seen.push(5),100);
  clock.fire([...tasks.keys()][0],10);
  clock.run();
  expect(seen).toEqual([1,3,4]);expect(tasks.size).toBe(0);
  idle.request(6,()=>seen.push(6),1);expect(tasks.size).toBe(0);
});

test('arbitrary timed cancellations and reused handles preserve deadline and tie order', () => {
  const {clock,idle,tasks}=fixture(), expected=new Map(), seen=[];
  idle.request(-1,()=>{},10000);holdInitialIdle(tasks);
  let seed=12345,order=0;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;};
  for(let i=0;i<500;i++){
    const id=random()%160,timeout=1+random()%97;
    idle.request(id,()=>seen.push(id),timeout);
    expected.set(id,{id,timeout,order:order++});
    if(i%3===0){const cancel=random()%160;idle.cancel(cancel);expected.delete(cancel);}
    expect(tasks.size).toBe(1);
  }
  idle.cancel(-1);clock.run();
  expect(seen).toEqual([...expected.values()].sort((a,b)=>a.timeout-b.timeout||a.order-b.order).map(x=>x.id));
  expect(tasks.size).toBe(0);
});

test('callbacks share their period deadline and nested requests wait for the next period', () => {
  const { clock, idle } = fixture();
  const seen = [];
  idle.request(1, deadline => {
    seen.push({ id: 1, at: clock.now(), budget: deadline.timeRemaining() });
    idle.request(3, nested => seen.push({ id: 3, at: clock.now(), budget: nested.timeRemaining() }), 0);
    clock.consume(3);
  }, 0);
  idle.request(2, deadline => seen.push({ id: 2, at: clock.now(), budget: deadline.timeRemaining() }), 0);
  clock.run();
  expect(seen).toEqual([{ id: 1, at: 1, budget: 10 }, { id: 2, at: 5, budget: 6 }, { id: 3, at: 11, budget: 10 }]);
});

test('positive timeout interrupts an idle backlog once, with no budget or retained timeout', () => {
  const { clock, idle, tasks } = fixture();
  let completed = 0;
  const seen = [];
  for (let i = 0; i < 16; i++) idle.request(i, deadline => {
    clock.consume(deadline.timeRemaining()); completed++;
  }, 0);
  idle.request(20, deadline => seen.push({ at: clock.now(), completed, didTimeout: deadline.didTimeout, remaining: deadline.timeRemaining() }), 5);
  clock.run();
  expect(seen).toEqual([{ at: 11, completed: 1, didTimeout: true, remaining: 0 }]);
  expect(completed).toBe(16);
  expect(tasks.size).toBe(0);
});

test('unsigned-long timeouts are chunked and rechecked before expiring', () => {
  let time = 0, next = 0;
  const timers = new Map(), seen = [];
  const idle = createIdleCallbacks({
    now: () => time,
    setTimer(callback, delay) {
      expect(delay).toBeGreaterThanOrEqual(1);
      expect(delay).toBeLessThanOrEqual(2147483647);
      timers.set(++next, { callback, delay });
      return next;
    },
    clearTimer: id => timers.delete(id),
    invoke: (callback, deadline) => callback(deadline),
  });
  idle.request(1, deadline => seen.push([deadline.didTimeout, deadline.timeRemaining()]), 4294967295);
  const fire = (id, at) => {
    time = at;
    const task = timers.get(id);
    timers.delete(id);
    task.callback();
  };
  expect(timers.get(1).delay).toBe(2147483647);
  // Exercise timeout tasks without running the idle-dispatch task: reaching a
  // host timer's maximum delay is not the idle callback's expiration.
  fire(1, 2147483647);
  expect(seen).toEqual([]);
  expect(timers.get(3).delay).toBe(2147483647);
  fire(3, 4294967294);
  expect(seen).toEqual([]);
  expect(timers.get(4).delay).toBe(1);
  fire(4, 4294967295);
  expect(seen).toEqual([[true, 0]]);
  expect(timers.size).toBe(0);
});

test('cancellation works before dispatch, inside a period and for timeout tasks', () => {
  const { clock, idle, tasks } = fixture();
  const seen = [];
  idle.request(1, () => seen.push(1), 1);
  idle.cancel(1);
  expect(tasks.size).toBe(0);
  idle.request(2, () => { seen.push(2); idle.cancel(3); }, 0);
  idle.request(3, () => seen.push(3), 3);
  idle.request(4, () => seen.push(4), 50);
  clock.run();
  expect(seen).toEqual([2, 4]);
  expect(clock.now()).toBeLessThan(50);
  expect(tasks.size).toBe(0);
});

test('disposal inside a callback clears remaining dispatch and timeout work', () => {
  const { clock, idle, tasks } = fixture();
  const seen = [];
  idle.request(1, () => { seen.push(1); idle.dispose(); idle.request(3, () => seen.push(3), 1); }, 0);
  idle.request(2, () => seen.push(2), 50);
  clock.run();
  expect(seen).toEqual([1]);
  expect(tasks.size).toBe(0);
  idle.dispose();
});

test('reported callback errors leave subsequent idle work runnable', () => {
  const { clock, idle, tasks, errors } = fixture();
  let complete = false;
  idle.request(1, () => { throw Error('page exception'); }, 0);
  idle.request(2, () => { complete = true; }, 0);
  clock.run();
  expect(errors).toEqual(['page exception']);
  expect(complete).toBe(true);
  expect(tasks.size).toBe(0);
});

test('idle priority runs timed callbacks at the next task boundary, untimed ones still wait', () => {
  const { clock, idle } = fixture({ priority: true });
  const seen = [];
  idle.request(1, () => seen.push('untimed'), 0);
  idle.request(2, deadline => seen.push(`timed:${deadline.didTimeout}:${deadline.timeRemaining()}`), 500);
  runPriorityIdleCallbacks();
  expect(seen).toEqual(['timed:false:10']);
  clock.run();
  expect(seen).toEqual(['timed:false:10', 'untimed']);
  idle.dispose();
});

test('without idle priority a task boundary leaves timed callbacks alone', () => {
  const { idle } = fixture();
  const seen = [];
  idle.request(1, () => seen.push('timed'), 500);
  runPriorityIdleCallbacks();
  expect(seen).toEqual([]);
  idle.dispose();
});

test('priority requests share one wakeup and release it on cancellation or disposal', () => {
  const { idle, tasks, clock } = fixture({ priority: true });
  for (let id = 1; id <= 100; id++) idle.request(id, () => {}, 500);
  expect(tasks.size).toBe(1);
  for (let id = 1; id <= 100; id++) idle.cancel(id);
  expect(tasks.size).toBe(0);
  let remaining;
  idle.request(101, deadline => { remaining = deadline.timeRemaining(); }, 1);
  clock.consume(5);
  runPriorityIdleCallbacks();
  expect(remaining).toBe(0);
  idle.request(102, () => {}, 500);
  idle.dispose();
  expect(tasks.size).toBe(0);
});

test('priority runs imminent deadlines before long tasks and yields at the slice boundary', () => {
  const {idle,clock} = fixture({priority:true});
  const seen = [];
  try {
    idle.request(1, () => {seen.push('long');clock.consume(30);}, 3000);
    idle.request(2, deadline => {
      seen.push(['urgent',deadline.didTimeout]);
      clock.consume(10);
    }, 4);
    idle.request(3, () => seen.push('equal'), 4);
    runPriorityIdleCallbacks();
    expect(seen).toEqual([['urgent',false]]);
    runPriorityIdleCallbacks();
    expect(seen).toEqual([['urgent',false],'equal','long']);
    clock.run();
    expect(seen).toHaveLength(3);
  } finally {idle.dispose();}
});

test('priority callbacks share time and a nested request gets a separate turn', () => {
  const {idle,clock,tasks} = fixture({priority:true});
  const seen = [];
  try {
    idle.request(1, d => {seen.push(d.timeRemaining());clock.consume(3);}, 100);
    idle.request(2, d => {
      seen.push(d.timeRemaining());
      idle.request(3, next => seen.push(next.timeRemaining()), 5);
    }, 100);
    runPriorityIdleCallbacks();
    expect(seen).toEqual([10,7]);
    clock.run();
    expect(seen).toEqual([10,7,10]);
    expect(tasks.size).toBe(0);
  } finally {idle.dispose();}
});

test('priority wakeup alone handles expired work and rearms after an overrun', () => {
  const {idle, clock, tasks} = fixture({priority:true});
  const seen = [];
  try {
    idle.request(1, d => { seen.push(d.didTimeout); clock.consume(12); }, 4);
    idle.request(2, d => seen.push(d.didTimeout), 5);
    expect(tasks.size).toBe(1);
    clock.run();
    expect(seen).toEqual([false,true]);
    expect(tasks.size).toBe(0);
  } finally { idle.dispose(); }
});

test('priority uses cancellable tasks while untimed callbacks retain their timer', () => {
  const queued = new Set(), seen = [];
  const {idle, tasks, clock} = fixture({
    priority: true,
    queueTask(callback) { queued.add(callback); return callback; },
    clearTask: callback => queued.delete(callback),
  });
  try {
    idle.request(1, () => seen.push('cancelled'), 4);
    expect(queued.size).toBe(1);
    expect(tasks.size).toBe(0);
    idle.cancel(1);
    expect(queued.size).toBe(0);
    idle.request(2, () => seen.push('untimed'), 0);
    idle.request(3, () => seen.push('timed'), 4);
    expect(tasks.size).toBe(1);
    expect(queued.size).toBe(1);
    runPriorityIdleCallbacks();
    expect(queued.size).toBe(0);
    clock.run();
    expect(seen).toEqual(['timed','untimed']);
    idle.request(4, () => {}, 4);
  } finally { idle.dispose(); }
  expect(queued.size).toBe(0);
});

test('a nested earlier deadline cannot hide already eligible work from the current priority slice', () => {
  const {idle, clock, tasks} = fixture({priority:true});
  const seen = [];
  try {
    idle.request(1, () => {
      seen.push('first');
      idle.request(3, () => seen.push('nested'), 1);
    }, 4);
    idle.request(2, d => seen.push(d.didTimeout ? 'late' : 'ready'), 4);
    runPriorityIdleCallbacks();
    expect(seen).toEqual(['first', 'ready']);
    clock.consume(20);
    clock.run();
    expect(seen).toEqual(['first', 'ready', 'nested']);
    expect(tasks.size).toBe(0);
  } finally { idle.dispose(); }
});

test('nested priority cancellation and replacement do not reinsert stale deadlines', () => {
  const {idle, clock, tasks} = fixture({priority:true});
  const seen = [];
  try {
    idle.request(1, () => {
      idle.request(2, () => seen.push('cancelled'), 1);
      idle.request(3, () => seen.push('replaced'), 1);
      idle.request(4, () => seen.push('untimed'), 0);
    }, 4);
    idle.request(5, () => {
      idle.cancel(2);
      idle.request(3, () => seen.push('current'), 2);
    }, 4);
    runPriorityIdleCallbacks();
    clock.run();
    expect(seen).toEqual(['current', 'untimed']);
    expect(tasks.size).toBe(0);
  } finally { idle.dispose(); }
});

test('before busy work a short nested deadline gets one follow-up turn within the original budget', () => {
  const {idle, clock} = fixture({priority:true});
  const seen = [];
  try {
    idle.request(1, () => {
      clock.consume(2);
      idle.request(2, d => {
        seen.push(d.timeRemaining());
        idle.request(3, () => seen.push('later'), 1);
      }, 4);
      idle.request(4, () => seen.push('long'), 100);
    }, 5);
    runPriorityIdleCallbacks(true);
    expect(seen).toEqual([8]);
    clock.consume(20);
    clock.run();
    expect(seen).toEqual([8,'later','long']);
  } finally { idle.dispose(); }
});

test('priority follow-up leaves work beyond the slice deadline for the next boundary', () => {
  const {idle, clock} = fixture({priority:true});
  const seen = [];
  try {
    idle.request(1, () => {
      clock.consume(9);
      idle.request(2, () => seen.push(2), 4);
    }, 1);
    runPriorityIdleCallbacks(true);
    expect(seen).toEqual([]);
    clock.run();
    expect(seen).toEqual([2]);
  } finally { idle.dispose(); }
});

test('a near-frame continuation gets the slice tail before distant callbacks or predicted work', () => {
  for (const mode of ['queued', 'predicted', 'short', 'cancelled']) {
    const {idle, clock} = fixture({priority:true});
    const seen = [];
    try {
      idle.request(1, () => {
        clock.consume(9);
        idle.request(3, d => {
          seen.push([d.didTimeout, d.timeRemaining()]);
          idle.request(4, () => seen.push('next'), 1);
        }, 4);
        if (mode === 'cancelled') idle.cancel(3);
      }, 4);
      if (mode === 'queued' || mode === 'cancelled') {
        idle.request(2, () => { seen.push('distant'); clock.consume(30); }, 3000);
      }
      runPriorityIdleCallbacks(true, mode === 'predicted' ? 6 : 2);
      expect(seen).toEqual(mode === 'short' ? [] : mode === 'cancelled' ? ['distant'] : [[false, 1]]);
      clock.run();
      if (mode === 'queued') expect(seen).toEqual([[false, 1], 'next', 'distant']);
    } finally { idle.dispose(); }
  }
});

test('a distant deadline cannot delay a nested urgent follow-up before busy work', () => {
  const {idle, clock} = fixture({priority:true});
  const seen = [];
  try {
    idle.request(1, () => {
      clock.consume(2);
      idle.request(3, d => seen.push(['nested', d.didTimeout, d.timeRemaining()]), 4);
    }, 4);
    idle.request(2, () => { seen.push('long'); clock.consume(30); }, 3000);
    runPriorityIdleCallbacks(true);
    expect(seen[0]).toEqual(['nested', false, 8]);
    clock.run();
    expect(seen).toEqual([['nested', false, 8], 'long']);
  } finally { idle.dispose(); }
});

test('cancelling the urgent follow-up leaves the original priority batch eligible', () => {
  const {idle} = fixture({priority:true});
  const seen = [];
  try {
    idle.request(1, () => {
      idle.request(3, () => seen.push('cancelled'), 4);
      idle.cancel(3);
    }, 4);
    idle.request(2, () => seen.push('original'), 3000);
    runPriorityIdleCallbacks(true);
    expect(seen).toEqual(['original']);
  } finally { idle.dispose(); }
});

test('idle deadlines quantize the remaining interval only after checking exact expiration', () => {
  const {idle,clock} = fixture({priority:true});
  const seen = [];
  try {
    clock.consume(0.09);
    idle.request(1, deadline => {
      clock.consume(0.01);
      seen.push(deadline.didTimeout, deadline.timeRemaining());
      clock.consume(9.95);
      seen.push(deadline.timeRemaining());
    }, 4);
    clock.consume(3.95);
    runPriorityIdleCallbacks();
    expect(seen).toEqual([false, 9.9, 0]);
  } finally { idle.dispose(); }
});

test('a timeout task that consumes the slice leaves one bounded urgent turn before busy work', () => {
  const {idle, clock} = fixture({priority:true});
  const seen = [];
  try {
    idle.request(1, d => {
      seen.push([d.didTimeout,d.timeRemaining()]);
      clock.consume(12);
      idle.request(2, next => {
        seen.push([next.didTimeout,next.timeRemaining()]);
        idle.request(3, () => seen.push('later'), 1);
      }, 4);
    }, 4);
    clock.consume(6);
    runPriorityIdleCallbacks(true);
    expect(seen).toEqual([[true,0],[false,4]]);
    clock.run();
    expect(seen.at(-1)).toBe('later');
  } finally { idle.dispose(); }
});

test('timeout recovery never starts a turn past the frame budget or for distant work', () => {
  for (const [cost, timeout] of [[16,1],[12,100]]) {
    const {idle,clock} = fixture({priority:true});
    let calls = 0;
    try {
      idle.request(1, () => {
        clock.consume(cost);
        idle.request(2, () => calls++, timeout);
      }, 1);
      clock.consume(2);
      runPriorityIdleCallbacks(true);
      expect(calls).toBe(0);
      clock.run();
      expect(calls).toBe(1);
    } finally { idle.dispose(); }
  }
});

test('priority can use remaining frame time for one imminent continuation after an on-time overrun', () => {
  for (const [work, timeout, beforeWork, expected] of [
    [11, 4, true, [[false, 5]]],
    [11, 4, false, []],
    [13, 4, true, []],
    [16, 1, true, []],
  ]) {
    const {idle, clock} = fixture({priority:true});
    const seen = [];
    try {
      idle.request(1, first => {
        expect(first.didTimeout).toBe(false);
        clock.consume(work);
        idle.request(2, next => {
          seen.push([next.didTimeout, next.timeRemaining()]);
          idle.request(3, () => seen.push('later'), 1);
        }, timeout);
      }, 4);
      runPriorityIdleCallbacks(beforeWork);
      expect(seen).toEqual(expected);
      clock.consume(100);
      clock.run();
      expect(seen.at(-1)).toBe('later');
    } finally { idle.dispose(); }
  }
});

test('a continuation expiring during its parent still gets the bounded recovery turn', () => {
  const {idle, clock} = fixture({priority:true});
  const seen = [];
  try {
    idle.request(1, () => {
      idle.request(2, next => seen.push([next.didTimeout, next.timeRemaining()]), 4);
      clock.consume(11);
    }, 4);
    runPriorityIdleCallbacks(true);
    expect(seen).toEqual([[true, 0]]);
  } finally { idle.dispose(); }
});

test('pre-task recovery serves the earliest existing deadline even without a nested request', () => {
  for (const nested of [false, true]) {
    const {idle,clock} = fixture({priority:true});
    const seen = [];
    try {
      idle.request(1, () => {
        clock.consume(12);
        if (nested) idle.request(4, () => seen.push('distant'), 100);
      }, 1);
      idle.request(2, d => seen.push([d.didTimeout,d.timeRemaining()]), 15);
      idle.request(3, () => seen.push('next'), 16);
      runPriorityIdleCallbacks(true);
      expect(seen).toEqual([[false,4]]);
      clock.consume(100);
      clock.run();
      expect(seen).toEqual(nested ? [[false,4],'next','distant'] : [[false,4],'next']);
    } finally {idle.dispose();}
  }
});

test('frame cost predicts imminent deadlines without increasing the recovery budget',()=>{
  for(const [cost,work,timeout,expected] of [
    [0,14,4,[]],[3,14,4,[]],[5,14,4,[[false,2]]],[80,14,11,[]],[80,16,1,[]],
  ]){
    const {idle,clock}=fixture({priority:true});
    const seen=[];
    try{
      idle.request(1,()=>{
        clock.consume(work);
        idle.request(2,d=>{
          seen.push([d.didTimeout,d.timeRemaining()]);
          idle.request(3,()=>seen.push('later'),1);
        },timeout);
      },1);
      runPriorityIdleCallbacks(true,cost);
      expect(seen).toEqual(expected);
      clock.run();
      expect(seen.at(-1)).toBe('later');
    }finally{idle.dispose();}
  }
});

test('recent timer cost admits one imminent idle continuation only for the same handler', () => {
  for (const mode of ['same','different','stale','disabled']) {
    const {idle, clock} = fixture({priority:true});
    const seen = [], wakes = [];
    let id = 0, calls = 0;
    const timers = createTimers({
      invoke: callback => callback(), nextId: () => ++id,
      invokeDrainsMicrotasks:true, measureNow:mode === 'disabled' ? null : clock.now,
      beforeTask: cost => runPriorityIdleCallbacks(true, cost),
      setTimer: callback => wakes.push(callback),
      queueTask: callback => clock.setTimer(callback, 0), clearTask: clock.clearTimer,
    });
    try {
      const handler = () => { calls++; clock.consume(200); };
      timers.schedule(() => handler(), 0, false, true, handler);
      wakes.shift()();
      if (mode === 'stale') clock.consume(2000);
      idle.request(1, () => {
        clock.consume(14);
        idle.request(2, d => {
          seen.push([d.didTimeout,d.timeRemaining()]);
          idle.request(3, () => seen.push('later'), 1);
        },4);
      },4);
      timers.schedule(() => handler(), 0, false, true, mode === 'different' ? () => {} : handler);
      wakes.shift()();
      expect(seen).toEqual(mode === 'same' ? [[false,2]] : []);
      clock.run();
      expect(seen).toEqual([mode === 'same' ? [false,2] : mode === 'disabled' ? [true,0] : [false,10], 'later']);
      expect(calls).toBe(2);
    } finally { timers.dispose(); idle.dispose(); }
  }
});

test('a continuing idle chain can use the frame tail before an unmeasured task', () => {
  for (const [duration, timeout, beforeWork, expected] of [
    [14, 4, true, [[false, 2]]],
    [14, 7, true, []],
    [16, 4, true, []],
    [14, 4, false, []],
  ]) {
    const {idle, clock} = fixture({priority:true});
    const seen = [];
    try {
      idle.request(1, () => {
        idle.request(2, () => {
          clock.consume(duration);
          idle.request(3, deadline => {
            seen.push([deadline.didTimeout, deadline.timeRemaining()]);
            idle.request(4, () => seen.push('later'), 1);
          }, timeout);
        }, 4);
      }, 4);
      runPriorityIdleCallbacks();
      runPriorityIdleCallbacks(beforeWork);
      expect(seen).toEqual(expected);
      clock.consume(150);
      clock.run();
      expect(seen.at(-1)).toBe('later');
    } finally { idle.dispose(); }
  }
});

test('a renderer message finishes prior microtasks before selecting priority work', () => {
  const {idle, clock} = fixture({priority:true});
  const order = [];
  const checkpoint = () => {
    order.push('previous reaction');
    idle.cancel(1);
    idle.request(2, deadline => order.push(['idle',deadline.didTimeout]), 2);
    runPriorityIdleCallbacks(true);
    order.push('checkpoint end');
  };
  try {
    runPriorityIdleCallbacks(true, 0, checkpoint);
    expect(order).toEqual([]);
    idle.request(1, () => order.push('cancelled'), 1);
    runPriorityIdleCallbacks(true, 0, checkpoint);
    order.push('message');
    clock.run();
    expect(order).toEqual(['previous reaction','checkpoint end',['idle',false],'message']);
  } finally { idle.dispose(); }
});

test('priority deadlines include the preceding renderer message checkpoint', () => {
  const {idle,clock} = fixture({priority:true});
  const seen = [];
  try {
    idle.request(1, deadline => seen.push([deadline.didTimeout,deadline.timeRemaining()]), 3);
    runPriorityIdleCallbacks(true, 0, () => clock.consume(5));
    expect(seen).toEqual([[true,0]]);
  } finally { idle.dispose(); }
});

test('keyboard bursts yield idle turns to input while timeouts retain their original deadlines',()=>{
  const {idle,clock,errors,tasks}=fixture();
  const events=[];
  const record=name=>deadline=>events.push([name,clock.now(),deadline.didTimeout,deadline.timeRemaining()]);
  idle.request(1,record('untimed'));
  idle.request(2,record('expires'),12);
  idle.noteInput();
  clock.setTimer(()=>idle.noteInput(),17);
  clock.setTimer(()=>idle.request(3,record('later')),20);
  clock.run();
  expect(errors).toEqual([]);
  expect(events).toEqual([['expires',12,true,0],['untimed',49,false,10],['later',50,false,9]]);
  expect(tasks.size).toBe(0);
});

test('input does not postpone timed priority work or resurrect a cancelled idle period',()=>{
  const {idle,clock,errors,tasks}=fixture({priority:true});
  const events=[];
  idle.noteInput();
  idle.request(1,d=>events.push([clock.now(),d.didTimeout]),12);
  idle.request(2,()=>events.push('cancelled'));
  idle.cancel(2);
  clock.run();
  expect(errors).toEqual([]);
  expect(events).toEqual([[1,false]]);
  idle.noteInput();
  idle.request(3,()=>events.push('disposed'));
  idle.dispose();
  expect(tasks.size).toBe(0);
});

test('busy turns defer an existing period without throttling its timeout or shortening input priority',()=>{
  const {clock,idle}=fixture();
  const events=[];
  idle.request(1,()=>events.push(['idle',clock.now()]));
  idle.request(2,d=>events.push(['timed',clock.now(),d.didTimeout]),55);
  idle.noteInput();
  idle.noteOverrun();
  clock.setTimer(()=>{
    events.push(['work',clock.now()]);
    clock.consume(40);
    idle.noteOverrun();
    clock.setTimer(()=>{
      clock.consume(40);
      idle.noteOverrun();
    },4);
  },20);
  clock.run();
  expect(events).toEqual([['work',20],['timed',60,true],['idle',120]]);
});
