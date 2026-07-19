import { parse } from 'yaml';
import { z } from 'zod';

const questionSchema = z.object({
  id: z.string().min(1),
  type: z.literal('single-choice'),
  prompt: z.string().min(1),
  options: z.array(z.string()).min(2),
  answer: z.string().min(1)
}).strict();

const courseSchema = z.object({
  id: z.string().regex(/^[A-Z]+\d+$/),
  version: z.number().int().positive(),
  title: z.string().min(1),
  kind: z.enum(['concept', 'operation']),
  objectives: z.array(z.string().min(1)).min(1),
  validator: z.string().min(1),
  quiz: z.object({
    passingScore: z.number().int().min(0).max(100),
    questions: z.array(questionSchema)
  }).strict()
}).strict();

export type CourseDocument = z.infer<typeof courseSchema>;

export function loadCourseDocument(source: string): CourseDocument {
  return courseSchema.parse(parse(source));
}
