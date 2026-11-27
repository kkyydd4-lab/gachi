import type { GradeGroupType, Question, LearningSession } from './domain.js';
export const AUTHORING_VERSION = 'gachi-assessment-v1' as const;
export interface AuthoredQuestion extends Omit<Question, 'id' | 'reviewStatus'> {
    evidenceQuotes: string[];
    categoryReason: string;
    optionRationales: string[];
}
export interface AuthoredPassage {
    subject: string; title: string; content: string; sourceNote: string;
    questions: AuthoredQuestion[];
}
export interface AssessmentPackage {
    schemaVersion: typeof AUTHORING_VERSION; title: string; gradeGroup: GradeGroupType;
    passages: AuthoredPassage[];
    shortResponse?: { passageIndex: number; prompt: string; expectedUnderstanding: string; evidenceExamples: string[]; fullExample: string; partialExample: string };
}
export interface PackageInspection { value?: AssessmentPackage; errors: string[]; warnings: string[]; }
export interface AuthoringState {
    session: LearningSession;
    package: AssessmentPackage;
    contentHash: string;
    baseSessionId: string;
}
export type AuthoringCommand =
    | { action: 'get'; sessionId: string }
    | { action: 'save'; requestId: string; package: AssessmentPackage; baseSessionId: string }
    | { action: 'approve'; sessionId: string; expectedHash: string; passageChecks: boolean[]; questionChecks: boolean[]; shortResponseChecked: boolean; warningsChecked: boolean }
    | { action: 'archive'; sessionId: string; expectedHash: string };
