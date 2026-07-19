export interface QuizQuestionAnswer {
  id: string;
  answer: string;
}

export function scoreQuiz(
  questions: QuizQuestionAnswer[],
  answers: Record<string, string>,
  passingScore: number
) {
  const correct = questions.filter((question) => answers[question.id] === question.answer).length;
  const total = questions.length;
  const score = total === 0 ? 100 : Math.round((correct / total) * 100);
  return { correct, total, score, passed: score >= passingScore };
}
