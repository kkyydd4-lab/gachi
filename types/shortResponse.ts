export type ResponseHelp = 'NONE' | 'INPUT' | 'CONTENT';
export type ResponseJudgment = 'CONFIRMED' | 'PARTIAL' | 'UNOBSERVED';
export type ResponseCriterion = 'understanding' | 'evidence' | 'connection' | 'communication';
export interface ShortResponseTask {
    version: string;
    sessionId: string;
    source: { assetId: string; title: string; content: string; hash: string };
    prompt: string;
    expectedUnderstanding: string;
    evidenceExamples: string[];
    fullExample: string;
    partialExample: string;
    rubricVersion: 'reading-explanation-v1';
    approvedBy: string;
    approvedName: string;
    approvedAt: string;
}
export type PublicResponseTask = Pick<ShortResponseTask, 'version' | 'source' | 'prompt' | 'rubricVersion'>;
export interface ResponseCriterionReview {
    criterion: ResponseCriterion;
    judgment: ResponseJudgment;
    studentEvidence: string;
}
export interface ShortResponseSubmission {
    attemptId: string;
    studentUid: string;
    studentName: string;
    academyId: string;
    grade: string;
    task: ShortResponseTask;
    text: string;
    help: ResponseHelp;
    phase: 'AFTER_CHOICE_RESULT';
    submittedAt: string;
    revision: number;
    review?: { criteria: ResponseCriterionReview[]; comment: string; teacherUid: string; teacherName: string; confirmedAt: string };
}
export interface PublicShortResponseSubmission extends Omit<ShortResponseSubmission, 'task'> { task: PublicResponseTask; }
export interface ShortResponseStatus {
    task: PublicResponseTask | null;
    submission: PublicShortResponseSubmission | null;
    unavailableReason?: string;
}
export interface TaskConfiguration {
    task: ShortResponseTask | null;
    sources: ShortResponseTask['source'][];
}
export type ShortResponseCommand =
    | { action: 'status'; attemptId: string }
    | { action: 'queue' }
    | { action: 'configuration'; sessionId: string }
    | { action: 'configure'; sessionId: string; expectedVersion: string; assetId: string; sourceHash: string;
        prompt: string; expectedUnderstanding: string; evidenceExamples: string[]; fullExample: string; partialExample: string; reviewed: true }
    | { action: 'submit'; attemptId: string; taskVersion: string; text: string; help: ResponseHelp }
    | { action: 'review'; attemptId: string; expectedRevision: number; criteria: ResponseCriterionReview[]; comment: string };
