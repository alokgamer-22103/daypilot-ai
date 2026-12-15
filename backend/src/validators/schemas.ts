import { z } from 'zod';
import { isValidTimezone } from '../utils/time';

export const hhmmRegex = /^([01]\d|2[0-3]):[0-5]\d$/;
export const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const registerSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128)
    .regex(/[A-Z]/, 'Password must include an uppercase letter')
    .regex(/[a-z]/, 'Password must include a lowercase letter')
    .regex(/[0-9]/, 'Password must include a number'),
  name: z.string().trim().min(1).max(100),
  timezone: z.string().refine(isValidTimezone, 'Invalid IANA timezone').default('UTC'),
  deviceName: z.string().max(100).optional(),
  platform: z.enum(['windows', 'android', 'web', 'other']).optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(128),
  deviceName: z.string().max(100).optional(),
  platform: z.enum(['windows', 'android', 'web', 'other']).optional(),
});

export const googleAuthSchema = z.object({
  idToken: z.string().min(10).optional(),
  code: z.string().min(4).optional(),
  codeVerifier: z.string().min(43).max(128).optional(),
  redirectUri: z.string().url().optional(),
  timezone: z.string().refine(isValidTimezone, 'Invalid IANA timezone').optional(),
  deviceName: z.string().max(100).optional(),
  platform: z.enum(['windows', 'android', 'web', 'other']).optional(),
}).refine((d) => Boolean(d.idToken || d.code), {
  message: 'Either idToken or authorization code must be provided',
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(20),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email(),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(16),
  newPassword: z
    .string()
    .min(8)
    .max(128)
    .regex(/[A-Z]/)
    .regex(/[a-z]/)
    .regex(/[0-9]/),
});

export const profilePatchSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  timezone: z.string().refine(isValidTimezone, 'Invalid IANA timezone').optional(),
  preferredLanguage: z.enum(['en', 'hi', 'hinglish']).optional(),
  dateFormat: z.enum(['YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY']).optional(),
  timeFormat: z.enum(['12h', '24h']).optional(),
  units: z.enum(['metric', 'imperial']).optional(),
  wakeUpTime: z.string().regex(hhmmRegex).optional(),
  sleepTime: z.string().regex(hhmmRegex).optional(),
  availableDailyHours: z.number().min(0.5).max(20).optional(),
  preferredBreakMinutes: z.number().int().min(5).max(90).optional(),
  selfiesEnabled: z.boolean().optional(),
  themeMode: z.enum(['dark', 'light', 'system']).optional(),
  missedDayLabel: z.string().trim().min(1).max(60).optional(),
  aiDataConsent: z.boolean().optional(),
});

export const roleKeyEnum = z.enum([
  'student',
  'youtuber',
  'business_owner',
  'freelancer',
  'developer',
  'gamer',
  'job',
  'content_creator',
  'other',
]);

export const onboardingCompleteSchema = z.object({
  basicProfile: profilePatchSchema.extend({
    name: z.string().trim().min(1).max(100),
    timezone: z.string().refine(isValidTimezone, 'Invalid IANA timezone'),
  }),
  roles: z.array(
    z.object({
      roleKey: roleKeyEnum,
      customLabel: z.string().max(80).optional(),
    })
  ).min(1),
  studentProfile: z
    .object({
      classOrGrade: z.string().trim().min(1).max(80),
      board: z.string().trim().min(1).max(80),
      customBoard: z.string().max(80).optional(),
      stateName: z.string().max(80).optional(),
      institutionName: z.string().max(150).optional(),
      examYear: z.number().int().min(2024).max(2040).optional(),
      targetPercentage: z.number().min(0).max(100).optional(),
      preparationLevel: z.string().max(50).optional(),
      dailyStudyHours: z.number().min(0.5).max(18).optional(),
      schoolTimings: z.string().max(100).optional(),
      coachingTimings: z.string().max(100).optional(),
      preferredStudyMethod: z.string().max(100).optional(),
      syllabusNotes: z.string().max(2000).optional(),
      subjects: z
        .array(
          z.object({
            subjectName: z.string().trim().min(1).max(80),
            strength: z.enum(['weak', 'neutral', 'strong']).default('neutral'),
            targetPercentage: z.number().min(0).max(100).optional(),
            syllabusTopics: z.string().max(1000).optional(),
          })
        )
        .default([]),
      exams: z
        .array(
          z.object({
            examName: z.string().trim().min(1).max(120),
            subject: z.string().trim().min(1).max(80),
            examDate: z.string().regex(isoDateRegex),
            examCenter: z.string().max(150).optional(),
            preparationStatus: z.enum(['not_started', 'in_progress', 'ready', 'completed']).default('not_started'),
            sourceUrl: z.string().url().optional().or(z.literal('')),
            verificationStatus: z.enum(['verified', 'unverified', 'changed']).default('unverified'),
          })
        )
        .default([]),
    })
    .optional(),
  youtubeProfile: z
    .object({
      channelName: z.string().trim().min(1).max(120),
      channelUrl: z.string().max(300).optional(),
      contentNiche: z.string().max(120).optional(),
      targetAudience: z.string().max(150).optional(),
      videoLanguage: z.string().max(60).optional(),
      contentFormat: z.enum(['long', 'shorts', 'both']).default('both'),
      liveStreamSchedule: z.string().max(150).optional(),
      uploadFrequency: z.string().max(80).optional(),
      currentSubscribers: z.number().int().min(0).default(0),
      currentWatchHours: z.number().min(0).default(0),
      targetSubscribers: z.number().int().min(0).default(1000),
      targetWatchHours: z.number().min(0).default(4000),
      monthlyIncomeGoal: z.number().min(0).default(0),
      recordingTimeMinutes: z.number().int().min(10).max(600).default(90),
      editingTimeMinutes: z.number().int().min(10).max(600).default(120),
      thumbnailTimeMinutes: z.number().int().min(5).max(300).default(30),
    })
    .optional(),
  businessProfiles: z
    .array(
      z.object({
        businessName: z.string().trim().min(1).max(120),
        businessType: z.string().trim().min(1).max(80),
        industry: z.string().max(80).optional(),
        servicesOrProducts: z.string().max(500).optional(),
        targetCustomers: z.string().max(300).optional(),
        currentStage: z.string().max(80).optional(),
        monthlyRevenueGoal: z.number().min(0).default(0),
        currentRevenue: z.number().min(0).default(0),
        workingHours: z.string().max(80).optional(),
        currentProjects: z.string().max(500).optional(),
        deadlines: z.string().max(500).optional(),
        marketingChannels: z.string().max(300).optional(),
        mainChallenges: z.string().max(500).optional(),
      })
    )
    .optional(),
});

export const morningCheckinSchema = z.object({
  localDate: z.string().regex(isoDateRegex).optional(),
  wakeUpTime: z.string().regex(hhmmRegex),
  lastSleepTime: z.string().regex(hhmmRegex),
  energyLevel: z.enum(['low', 'medium', 'high']),
  mood: z.enum(['happy', 'normal', 'tired', 'stressed']),
  availableHours: z.number().min(0.5).max(20),
  urgentTasks: z.string().max(1000).optional(),
  scheduleChanges: z.string().max(1000).optional(),
  selfiePhotoId: z.string().uuid().optional().nullable(),
  isBackfilled: z.boolean().default(false),
});

export const nightCheckinSchema = z.object({
  localDate: z.string().regex(isoDateRegex).optional(),
  productivityRating: z.number().int().min(1).max(5),
  bedtimeHHMM: z.string().regex(hhmmRegex),
  completedSummary: z.string().max(2000).optional(),
  unfinishedSummary: z.string().max(2000).optional(),
  notes: z.string().max(2000).optional(),
  tomorrowMainGoal: z.string().max(300).optional(),
});

export const generatePlanSchema = z.object({
  localDate: z.string().regex(isoDateRegex).optional(),
  includeUnfinishedCarryover: z.boolean().default(true),
  fixedCommitments: z
    .array(
      z.object({
        title: z.string().min(1).max(120),
        startTime: z.string().regex(hhmmRegex),
        endTime: z.string().regex(hhmmRegex),
        category: z.enum(['study', 'youtube', 'business', 'personal', 'other']).default('personal'),
      })
    )
    .default([]),
  customFocusNote: z.string().max(500).optional(),
});

export const createTaskSchema = z.object({
  localDate: z.string().regex(isoDateRegex).optional(),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).optional(),
  category: z.enum(['study', 'youtube', 'business', 'personal', 'other']).default('personal'),
  startTime: z.string().regex(hhmmRegex).optional().nullable(),
  endTime: z.string().regex(hhmmRegex).optional().nullable(),
  durationMinutes: z.number().int().min(5).max(720).default(30),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  goalId: z.string().uuid().optional().nullable(),
  isFixed: z.boolean().default(false),
  isBreakOrMeal: z.boolean().default(false),
  recurrenceRule: z.enum(['none', 'daily', 'weekly', 'custom']).default('none'),
  recurrenceDays: z.string().max(50).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
  clientSyncId: z.string().max(100).optional(),
  subtasks: z.array(z.string().trim().min(1).max(200)).default([]),
});

export const patchTaskSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(2000).optional().nullable(),
  category: z.enum(['study', 'youtube', 'business', 'personal', 'other']).optional(),
  localDate: z.string().regex(isoDateRegex).optional(),
  startTime: z.string().regex(hhmmRegex).optional().nullable(),
  endTime: z.string().regex(hhmmRegex).optional().nullable(),
  durationMinutes: z.number().int().min(5).max(720).optional(),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
  status: z.enum(['pending', 'in_progress', 'completed', 'skipped', 'deferred']).optional(),
  skipReason: z.string().max(300).optional().nullable(),
  sortOrder: z.number().int().min(0).optional(),
  notes: z.string().max(2000).optional().nullable(),
  trackedSeconds: z.number().int().min(0).optional(),
  expectedVersion: z.number().int().min(1).optional(),
});

export const createGoalSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(1000).optional(),
  category: z.enum(['study', 'youtube', 'business', 'personal', 'other']).default('personal'),
  targetDate: z.string().regex(isoDateRegex).optional().nullable(),
  isTomorrowGoal: z.boolean().default(false),
});

export const patchGoalSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(1000).optional().nullable(),
  category: z.enum(['study', 'youtube', 'business', 'personal', 'other']).optional(),
  targetDate: z.string().regex(isoDateRegex).optional().nullable(),
  isTomorrowGoal: z.boolean().optional(),
  status: z.enum(['active', 'completed', 'archived']).optional(),
  progressPercent: z.number().min(0).max(100).optional(),
});

export const chatMessageSchema = z.object({
  message: z.string().trim().min(1).max(4000),
  localDate: z.string().regex(isoDateRegex).optional(),
  confirmActionId: z.string().uuid().optional(),
});

export const settingsPatchSchema = z.object({
  aiProvider: z
    .object({
      provider: z.enum(['none', 'gemini', 'openai', 'local', 'manual']),
      modelName: z.string().max(100).optional().nullable(),
      apiKey: z.string().max(300).optional().nullable(),
      localEndpoint: z.string().url().optional().nullable(),
      monthlyBudgetUsd: z.number().min(0).max(10000).optional().nullable(),
      chatRetentionDays: z.number().int().min(0).max(365).optional(),
    })
    .optional(),
  notifications: z
    .object({
      morningCheckinEnabled: z.boolean().optional(),
      morningCheckinTime: z.string().regex(hhmmRegex).optional(),
      nextTaskEnabled: z.boolean().optional(),
      examDeadlineEnabled: z.boolean().optional(),
      youtubeUploadEnabled: z.boolean().optional(),
      businessDeadlineEnabled: z.boolean().optional(),
      nightReviewEnabled: z.boolean().optional(),
      nightReviewTime: z.string().regex(hhmmRegex).optional(),
      sleepReminderEnabled: z.boolean().optional(),
      sleepReminderTime: z.string().regex(hhmmRegex).optional(),
      quietHoursStart: z.string().regex(hhmmRegex).optional(),
      quietHoursEnd: z.string().regex(hhmmRegex).optional(),
      fcmToken: z.string().max(500).optional().nullable(),
    })
    .optional(),
});
