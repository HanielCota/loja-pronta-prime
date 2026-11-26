type ResumeLesson = {
  id: string;
  title: string;
  completed: boolean;
  viewed?: boolean;
};

export function selectCourseResume(
  lessons: readonly ResumeLesson[],
  savedLessonId?: string | null,
) {
  const saved = lessons.find((lesson) => lesson.id === savedLessonId && !lesson.completed);
  return {
    next: saved ?? lessons.find((lesson) => !lesson.completed),
    started: Boolean(saved) || lessons.some((lesson) => lesson.completed || lesson.viewed),
  };
}
