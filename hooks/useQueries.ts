import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AssetService, AuthService, AcademyService, ConfigService, LearningSessionService, ConsultationService, ManualService, TeacherQualityService } from '../services/api';
import { UserAccount, Asset, Academy, AdminConfig, GradeGroupType, AssetStatus, LearningSessionStatus, OperationManual, TeacherQualityCheck } from '../types';

// Keys
export const QUERY_KEYS = {
    assets: ['assets'] as const,
    users: ['users'] as const,
    academies: ['academies'] as const,
    config: ['config'] as const,
    learningSessions: ['learningSessions'] as const,
    consultationRequests: ['consultationRequests'] as const,
    manuals: ['manuals'] as const,
    qualityChecks: ['qualityChecks'] as const,
};

// Hooks

export const useAssets = () => {
    return useQuery({
        queryKey: QUERY_KEYS.assets,
        queryFn: () => AssetService.getAllAssets(),
    });
};

export const useUsers = () => {
    return useQuery({
        queryKey: QUERY_KEYS.users,
        queryFn: () => AuthService.getAllUsers(),
    });
};

export const useAcademies = () => {
    return useQuery({
        queryKey: QUERY_KEYS.academies,
        queryFn: () => AcademyService.getAcademies(),
    });
};

export const useConfig = () => {
    return useQuery({
        queryKey: QUERY_KEYS.config,
        queryFn: async () => {
            const config = await ConfigService.getConfig();
            return config || {
                gradeGroup: '초등 중학년' as GradeGroupType,
                targetSubject: '종합(인문+사회+과학+예술)',
                countPerCategory: {},
                promptTemplates: {}
            } as AdminConfig;
        },
    });
};

// Mutations

export const useUpdateAssetStatus = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, status }: { id: string; status: AssetStatus }) =>
            AssetService.updateAssetStatus(id, status),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.assets });
        },
    });

};

export const useUpdateAsset = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (asset: Asset) => AssetService.updateAsset(asset),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.assets });
        },
    });
};


export const useDeleteUser = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (uid: string) => AuthService.deleteUser(uid),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.users });
        },
    });
};

export const useUpdateUser = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (user: UserAccount) => {
            if (!await AuthService.updateUser(user)) throw new Error('사용자 수정 또는 승인 저장에 실패했습니다.');
            return true;
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.users });
        },
    });
};

export const useCreateAcademy = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ name, region }: { name: string; region: string }) =>
            AcademyService.createAcademy(name, region),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.academies });
        },
    });
};

export const useSaveConfig = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (config: AdminConfig) => ConfigService.saveConfig(config),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.config });
        },
    });
};

export const useConsultationRequests = () => {
    return useQuery({
        queryKey: QUERY_KEYS.consultationRequests,
        queryFn: () => ConsultationService.getAllRequests(),
        refetchInterval: 30_000,
    });
};

export const useManuals = () => {
    return useQuery({
        queryKey: QUERY_KEYS.manuals,
        queryFn: () => ManualService.getAll(),
    });
};

export const useSaveManual = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (manual: OperationManual) => ManualService.save(manual),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.manuals });
        },
    });
};

export const useDeleteManual = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (id: string) => ManualService.delete(id),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.manuals });
        },
    });
};

export const useQualityChecks = () => {
    return useQuery({
        queryKey: QUERY_KEYS.qualityChecks,
        queryFn: () => TeacherQualityService.getAll(),
    });
};

export const useSaveQualityCheck = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (check: TeacherQualityCheck) => TeacherQualityService.save(check),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.qualityChecks });
        },
    });
};

export const useLearningSessions = () => {
    return useQuery({
        queryKey: QUERY_KEYS.learningSessions,
        queryFn: () => LearningSessionService.getAllSessions(),
    });
};

export const useUpdateLearningSessionStatus = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async ({ sessionId, status }: { sessionId: string; status: LearningSessionStatus }) => {
            await LearningSessionService.updateSessionStatus(sessionId, status);
            // 상태가 바뀌면 번호를 다시 매긴다 — 반려한 차시가 번호를 물고 있으면
            // 승인된 차시 번호에 구멍이 생겨 제목이 꼬인다.
            const sessions = await LearningSessionService.getAllSessions();
            const grade = sessions.find(s => s.sessionId === sessionId)?.gradeGroup;
            if (grade) await LearningSessionService.renumberByGrade(grade);
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.learningSessions });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.assets });
        },
    });
};

export const useDeleteLearningSession = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (sessionId: string) => {
            // Get session to find asset IDs
            const sessions = await LearningSessionService.getAllSessions();
            const session = sessions.find(s => s.sessionId === sessionId);
            if (session) {
                // Delete all assets in this session
                for (const assetId of session.assetIds) {
                    await AssetService.deleteAsset(assetId);
                }
            }
            // Delete session itself
            await LearningSessionService.deleteSession(sessionId);
            // 삭제로 비어 버린 번호를 메운다
            if (session?.gradeGroup) await LearningSessionService.renumberByGrade(session.gradeGroup);
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.learningSessions });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.assets });
        },
    });
};
