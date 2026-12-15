import { describe, it, expect, beforeEach } from 'vitest';
import worker, { app } from '../src/index';
import { createTestEnv } from './helpers/mockEnv';
import { computeCalendarDayStatus } from '../src/routes/calendar';
import { generateRuleBasedPlan, hasOverlappingTasks, testAiProviderConnection } from '../src/services/aiService';
import { getLocalDateString, getNextLocalMidnightUtc, resolveBedtimeLocalDate } from '../src/utils/time';
import { decryptSecret, encryptSecret } from '../src/utils/crypto';
import type { Env } from '../src/types/env';
import type Database from 'better-sqlite3';

let env: Env;
let sqlite: Database.Database;

async function req(path: string, init: RequestInit = {}, token?: string) {
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return app.request(path, { ...init, headers }, env);
}

async function registerUser(email: string, name = 'Alok', timezone = 'Asia/Kolkata') {
  const res = await req('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      email,
      password: 'Password123',
      name,
      timezone,
      platform: 'windows',
    }),
  });
  expect(res.status).toBe(201);
  return (await res.json()) as {
    user: { id: string; email: string; name: string };
    accessToken: string;
    refreshToken: string;
    sessionId: string;
  };
}

describe('DayPilot AI Backend Integration & Unit Tests', () => {
  beforeEach(() => {
    const created = createTestEnv();
    env = created.env;
    sqlite = created.sqlite;
  });

  it('registers, logs in, refreshes tokens, and revokes session on logout', async () => {
    const reg = await registerUser('alok@example.com');
    expect(reg.accessToken).toBeTruthy();

    // Duplicate email rejected
    const dup = await req('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email: 'alok@example.com', password: 'Password123', name: 'Alok' }),
    });
    expect(dup.status).toBe(409);

    // Wrong password rejected
    const badLogin = await req('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'alok@example.com', password: 'WrongPassword1' }),
    });
    expect(badLogin.status).toBe(401);

    // Valid login
    const login = await req('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'alok@example.com', password: 'Password123' }),
    });
    expect(login.status).toBe(200);
    const loginJson = (await login.json()) as { accessToken: string; refreshToken: string };

    // Refresh token rotation
    const refresh = await req('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken: loginJson.refreshToken }),
    });
    expect(refresh.status).toBe(200);
    const refreshJson = (await refresh.json()) as { accessToken: string; refreshToken: string };
    expect(refreshJson.refreshToken).not.toBe(loginJson.refreshToken);

    // Logout revokes session immediately
    const logout = await req('/auth/logout', { method: 'POST' }, refreshJson.accessToken);
    expect(logout.status).toBe(200);

    const afterLogout = await req('/profile', { method: 'GET' }, refreshJson.accessToken);
    expect(afterLogout.status).toBe(401);
  });

  it('enforces strict user data isolation across tasks and photos', async () => {
    const userA = await registerUser('usera@example.com', 'User A');
    const userB = await registerUser('userb@example.com', 'User B');

    const createTask = await req(
      '/tasks',
      {
        method: 'POST',
        body: JSON.stringify({ title: 'User A Secret Task', category: 'study', durationMinutes: 45 }),
      },
      userA.accessToken
    );
    expect(createTask.status).toBe(201);
    const taskJson = (await createTask.json()) as { task: { id: string } };

    // User B cannot see or patch User A's task
    const bList = await req('/tasks', { method: 'GET' }, userB.accessToken);
    const bListJson = (await bList.json()) as { tasks: unknown[] };
    expect(bListJson.tasks).toHaveLength(0);

    const bPatch = await req(
      `/tasks/${taskJson.task.id}`,
      { method: 'PATCH', body: JSON.stringify({ status: 'completed' }) },
      userB.accessToken
    );
    expect(bPatch.status).toBe(404);

    // Photo upload & authorization
    const form = new FormData();
    form.append('file', new File([new Uint8Array([1, 2, 3, 4])], 'selfie.jpg', { type: 'image/jpeg' }));
    form.append('photoType', 'morning_selfie');
    const uploadRes = await req('/photos', { method: 'POST', body: form }, userA.accessToken);
    expect(uploadRes.status).toBe(201);
    const photoJson = (await uploadRes.json()) as { photo: { id: string } };

    // Owner can retrieve photo
    const ownerGet = await req(`/photos/${photoJson.photo.id}`, { method: 'GET' }, userA.accessToken);
    expect(ownerGet.status).toBe(200);

    // User B is denied
    const otherGet = await req(`/photos/${photoJson.photo.id}`, { method: 'GET' }, userB.accessToken);
    expect(otherGet.status).toBe(404);
  });

  it('updates profile and completes multi-role onboarding (Student, YouTuber, Business)', async () => {
    const user = await registerUser('multi@example.com');

    const patchProfile = await req(
      '/profile',
      {
        method: 'PATCH',
        body: JSON.stringify({ preferredLanguage: 'hinglish', availableDailyHours: 9 }),
      },
      user.accessToken
    );
    expect(patchProfile.status).toBe(200);

    const onboard = await req(
      '/onboarding/complete',
      {
        method: 'POST',
        body: JSON.stringify({
          basicProfile: { name: 'Alok Yadav', timezone: 'Asia/Kolkata', wakeUpTime: '06:30', sleepTime: '23:00' },
          roles: [{ roleKey: 'student' }, { roleKey: 'youtuber' }, { roleKey: 'business_owner' }],
          studentProfile: {
            classOrGrade: 'Class 10',
            board: 'UP Board',
            examYear: 2027,
            targetPercentage: 85,
            subjects: [{ subjectName: 'Maths', strength: 'weak', targetPercentage: 80 }],
            exams: [
              {
                examName: 'UP Board High School',
                subject: 'Maths',
                examDate: '2027-02-20',
                verificationStatus: 'unverified',
              },
            ],
          },
          youtubeProfile: {
            channelName: 'Alok Gaming',
            contentFormat: 'both',
            currentSubscribers: 450,
            targetSubscribers: 1000,
          },
          businessProfiles: [
            {
              businessName: 'DayPilot Hosting',
              businessType: 'Hosting business',
              monthlyRevenueGoal: 50000,
            },
          ],
        }),
      },
      user.accessToken
    );
    expect(onboard.status).toBe(200);

    const getOnboard = await req('/onboarding', { method: 'GET' }, user.accessToken);
    const data = (await getOnboard.json()) as {
      onboardingCompleted: boolean;
      roles: unknown[];
      subjects: unknown[];
      businesses: unknown[];
    };
    expect(data.onboardingCompleted).toBe(true);
    expect(data.roles).toHaveLength(3);
    expect(data.subjects).toHaveLength(1);
    expect(data.businesses).toHaveLength(1);
  });

  it('generates non-overlapping daily plan and handles offline sync + version conflicts', async () => {
    const user = await registerUser('planner@example.com');
    await req(
      '/checkins/morning',
      {
        method: 'POST',
        body: JSON.stringify({
          localDate: '2026-12-15',
          wakeUpTime: '07:00',
          lastSleepTime: '23:00',
          energyLevel: 'high',
          mood: 'happy',
          availableHours: 7,
        }),
      },
      user.accessToken
    );

    const planRes = await req(
      '/plans/generate',
      {
        method: 'POST',
        body: JSON.stringify({
          localDate: '2026-12-15',
          fixedCommitments: [
            { title: 'Live Stream', startTime: '16:00', endTime: '18:00', category: 'youtube' },
          ],
        }),
      },
      user.accessToken
    );
    expect(planRes.status).toBe(201);
    const planData = (await planRes.json()) as {
      tasks: Array<{ start_time: string; end_time: string }>;
    };
    expect(planData.tasks.length).toBeGreaterThan(2);
    expect(
      hasOverlappingTasks(
        planData.tasks.map((t) => ({ startTime: t.start_time, endTime: t.end_time }))
      )
    ).toBe(false);

    // Offline sync deduplication via clientSyncId
    const t1 = await req(
      '/tasks',
      {
        method: 'POST',
        body: JSON.stringify({ title: 'Offline Task', clientSyncId: 'sync-uuid-1' }),
      },
      user.accessToken
    );
    expect(t1.status).toBe(201);
    const t1Json = (await t1.json()) as { task: { id: string; version: number } };

    const t1Dup = await req(
      '/tasks',
      {
        method: 'POST',
        body: JSON.stringify({ title: 'Offline Task', clientSyncId: 'sync-uuid-1' }),
      },
      user.accessToken
    );
    expect(t1Dup.status).toBe(200);

    // Conflict resolution: stale expectedVersion returns 409
    const completeOk = await req(
      `/tasks/${t1Json.task.id}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status: 'completed', expectedVersion: 1 }),
      },
      user.accessToken
    );
    expect(completeOk.status).toBe(200);

    const staleUpdate = await req(
      `/tasks/${t1Json.task.id}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ title: 'Stale Edit', expectedVersion: 1 }),
      },
      user.accessToken
    );
    expect(staleUpdate.status).toBe(409);
  });

  it('handles timezone dates, post-midnight bedtime, and midnight chat reset', async () => {
    expect(resolveBedtimeLocalDate('2026-12-15', '01:15')).toBe('2026-12-16');
    expect(resolveBedtimeLocalDate('2026-12-15', '23:15')).toBe('2026-12-15');
    expect(getLocalDateString('Asia/Kolkata', new Date('2026-12-15T20:00:00Z'))).toBe('2026-12-16');

    const midnightUtc = getNextLocalMidnightUtc('America/New_York', new Date('2026-03-08T04:30:00Z'));
    expect(midnightUtc).toContain('2026-03-08');

    const user = await registerUser('chat@example.com');
    const msgRes = await req(
      '/chat/message',
      {
        method: 'POST',
        body: JSON.stringify({ message: 'What should I do now?', localDate: '2026-12-15' }),
      },
      user.accessToken
    );
    expect(msgRes.status).toBe(200);

    // Force-expire chat messages in DB and verify cron + GET /chat/today hide/delete expired content
    sqlite.prepare("UPDATE chat_messages SET expires_at = '2020-01-01T00:00:00.000Z'").run();
    sqlite.prepare("UPDATE chat_sessions SET expires_at = '2020-01-01T00:00:00.000Z'").run();

    await worker.scheduled({} as ScheduledEvent, env, {} as ExecutionContext);

    const todayChat = await req('/chat/today?date=2026-12-15', { method: 'GET' }, user.accessToken);
    const chatData = (await todayChat.json()) as { messages: unknown[] };
    expect(chatData.messages).toHaveLength(0);
  });

  it('computes calendar colors accurately and encrypts AI keys safely', async () => {
    expect(
      computeCalendarDayStatus({
        date: '2026-12-10',
        today: '2026-12-15',
        hasCheckin: false,
        hasReview: false,
        totalTasks: 0,
        completedTasks: 0,
        missedDayLabel: 'Waste / No check-in',
      }).color
    ).toBe('red');

    expect(
      computeCalendarDayStatus({
        date: '2026-12-14',
        today: '2026-12-15',
        hasCheckin: true,
        hasReview: true,
        totalTasks: 4,
        completedTasks: 4,
        missedDayLabel: 'Waste / No check-in',
      }).color
    ).toBe('green');

    expect(
      computeCalendarDayStatus({
        date: '2026-12-20',
        today: '2026-12-15',
        hasCheckin: false,
        hasReview: false,
        totalTasks: 0,
        completedTasks: 0,
        missedDayLabel: 'Waste / No check-in',
      }).color
    ).toBe('gray');

    const { ciphertext, iv } = await encryptSecret('sk-test-secret', env.ENCRYPTION_MASTER_KEY);
    expect(ciphertext).not.toContain('sk-test-secret');
    const decrypted = await decryptSecret(ciphertext, iv, env.ENCRYPTION_MASTER_KEY);
    expect(decrypted).toBe('sk-test-secret');

    const missingKeyTest = await testAiProviderConnection('gemini', null, null);
    expect(missingKeyTest.ok).toBe(false);

    const rulePlan = generateRuleBasedPlan({
      localDate: '2026-12-15',
      userName: 'Alok',
      wakeUpTime: '07:00',
      sleepTime: '23:00',
      availableHours: 6,
      preferredBreakMinutes: 15,
      energyLevel: 'medium',
      mood: 'normal',
      roles: ['student'],
      weakSubjects: ['Maths'],
      strongSubjects: ['English'],
      upcomingExams: [],
      businesses: [],
      tomorrowGoals: [],
      unfinishedTasks: [],
      fixedCommitments: [],
    });
    expect(rulePlan.tasks.some((t) => t.isBreakOrMeal)).toBe(true);
    expect(hasOverlappingTasks(rulePlan.tasks)).toBe(false);
  });

  it('rejects expired sessions', async () => {
    const user = await registerUser('expired@example.com');
    sqlite.prepare("UPDATE sessions SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?").run(
      user.sessionId
    );

    const res = await req('/profile', { method: 'GET' }, user.accessToken);
    expect(res.status).toBe(401);
  });
});
