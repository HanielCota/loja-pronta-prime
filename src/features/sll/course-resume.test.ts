import { expect, test } from 'bun:test';
import { selectCourseResume } from './course-resume';

const first = { id: 'first', title: 'First lesson', completed: false };
const second = { id: 'second', title: 'Second lesson', completed: false };

test('starts with the first unfinished lesson and advances after completion', () => {
  expect(selectCourseResume([first, second])).toEqual({ next: first, started: false });
  expect(selectCourseResume([{ ...first, completed: true }, second], first.id)).toEqual({
    next: second,
    started: true,
  });
});

test('resumes a saved unfinished lesson only when it is among the available lessons', () => {
  expect(selectCourseResume([first, second], second.id)).toEqual({ next: second, started: true });
  expect(selectCourseResume([{ ...first, viewed: true }, second], 'locked')).toEqual({
    next: { ...first, viewed: true },
    started: true,
  });
});

test('returns no shortcut after completion or with no available lessons', () => {
  expect(selectCourseResume([{ ...first, completed: true }], first.id)).toEqual({
    next: undefined,
    started: true,
  });
  expect(selectCourseResume([])).toEqual({ next: undefined, started: false });
});
