import type { DiagnosticPassage, Question, GradeGroupType, TestResult } from './domain.js';
export type DeliveredQuestion = Pick<Question, 'id' | 'category' | 'question' | 'options' | 'type' | 'context'>;
export type DeliveredPassage = Omit<DiagnosticPassage, 'questions'> & { questions: DeliveredQuestion[] };
export interface ServerAssessment {
    attemptId: string;
    learningSessionId: string;
    gradeGroup: GradeGroupType;
    formVersion: string;
    startedAt: number;
    deadlineAt: number;
    serverNow: number;
    passages: DeliveredPassage[];
    answers: Record<number, number>;
    revision: number;
    status: 'ACTIVE' | 'COMPLETED';
    result?: TestResult;
}
export type AssessmentRequest = { action: 'start'; requestId: string } | { action: 'resume' | 'submit'; attemptId: string }
    | { action: 'save'; attemptId: string; revision: number; answers: Record<number, number> };
