import { Hono } from 'hono';
import type { AppVariables, Env } from '../types/env';
import { requireAuth } from '../middleware/auth';
import { onboardingCompleteSchema, profilePatchSchema } from '../validators/schemas';
import { AppError } from '../utils/errors';
import { generateUuid } from '../utils/crypto';
import { nowUtcIso } from '../utils/time';

const profileRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

profileRoutes.use('*', requireAuth);

profileRoutes.get('/profile', async (c) => {
  const auth = c.get('auth')!;

  const profile = await c.env.DB.prepare(
    `SELECT p.*, u.email, u.email_verified, u.onboarding_completed
     FROM user_profiles p
     JOIN users u ON u.id = p.user_id
     WHERE p.user_id = ?`
  )
    .bind(auth.userId)
    .first();

  if (!profile) {
    throw new AppError(404, 'PROFILE_NOT_FOUND', 'User profile not found.');
  }

  const roles = await c.env.DB.prepare('SELECT id, role_key, custom_label FROM user_roles WHERE user_id = ?')
    .bind(auth.userId)
    .all();

  return c.json({
    profile,
    roles: roles.results,
  });
});

profileRoutes.patch('/profile', async (c) => {
  const auth = c.get('auth')!;
  const body = await c.req.json().catch(() => null);
  const parsed = profilePatchSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid profile update payload.', parsed.error.flatten());
  }

  const d = parsed.data;
  const now = nowUtcIso();
  const sets: string[] = [];
  const vals: unknown[] = [];

  const mapField = (col: string, val: unknown) => {
    if (val !== undefined) {
      sets.push(`${col} = ?`);
      vals.push(val);
    }
  };

  mapField('name', d.name);
  mapField('timezone', d.timezone);
  mapField('preferred_language', d.preferredLanguage);
  mapField('date_format', d.dateFormat);
  mapField('time_format', d.timeFormat);
  mapField('units', d.units);
  mapField('wake_up_time', d.wakeUpTime);
  mapField('sleep_time', d.sleepTime);
  mapField('available_daily_hours', d.availableDailyHours);
  mapField('preferred_break_minutes', d.preferredBreakMinutes);
  mapField('selfies_enabled', d.selfiesEnabled === undefined ? undefined : d.selfiesEnabled ? 1 : 0);
  mapField('theme_mode', d.themeMode);
  mapField('missed_day_label', d.missedDayLabel);
  if (d.aiDataConsent !== undefined) {
    sets.push('ai_data_consent = ?');
    vals.push(d.aiDataConsent ? 1 : 0);
    if (d.aiDataConsent) {
      sets.push('ai_consent_at = ?');
      vals.push(now);
    }
  }

  if (sets.length === 0) {
    throw new AppError(400, 'NO_CHANGES', 'No fields provided to update.');
  }

  sets.push('updated_at = ?');
  vals.push(now, auth.userId);

  await c.env.DB.prepare(`UPDATE user_profiles SET ${sets.join(', ')} WHERE user_id = ?`)
    .bind(...vals)
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM user_profiles WHERE user_id = ?')
    .bind(auth.userId)
    .first();

  return c.json({ profile: updated });
});

profileRoutes.get('/onboarding', async (c) => {
  const auth = c.get('auth')!;

  const [user, profile, roles, studyProfile, subjects, exams, youtubeProfile, businesses] = await Promise.all([
    c.env.DB.prepare('SELECT onboarding_completed FROM users WHERE id = ?').bind(auth.userId).first<{ onboarding_completed: number }>(),
    c.env.DB.prepare('SELECT * FROM user_profiles WHERE user_id = ?').bind(auth.userId).first(),
    c.env.DB.prepare('SELECT role_key, custom_label FROM user_roles WHERE user_id = ?').bind(auth.userId).all(),
    c.env.DB.prepare('SELECT * FROM study_profiles WHERE user_id = ?').bind(auth.userId).first(),
    c.env.DB.prepare('SELECT * FROM study_subjects WHERE user_id = ?').bind(auth.userId).all(),
    c.env.DB.prepare('SELECT * FROM exam_schedules WHERE user_id = ? ORDER BY exam_date ASC').bind(auth.userId).all(),
    c.env.DB.prepare('SELECT * FROM youtube_profiles WHERE user_id = ?').bind(auth.userId).first(),
    c.env.DB.prepare('SELECT * FROM business_profiles WHERE user_id = ?').bind(auth.userId).all(),
  ]);

  return c.json({
    onboardingCompleted: Boolean(user?.onboarding_completed),
    profile,
    roles: roles.results,
    studyProfile,
    subjects: subjects.results,
    exams: exams.results,
    youtubeProfile,
    businesses: businesses.results,
  });
});

profileRoutes.post('/onboarding/complete', async (c) => {
  const auth = c.get('auth')!;
  const body = await c.req.json().catch(() => null);
  const parsed = onboardingCompleteSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid onboarding data.', parsed.error.flatten());
  }

  const data = parsed.data;
  const now = nowUtcIso();
  const stmts: D1PreparedStatement[] = [];

  // 1. Update basic profile
  const bp = data.basicProfile;
  stmts.push(
    c.env.DB.prepare(
      `UPDATE user_profiles SET
         name = ?, timezone = ?, preferred_language = COALESCE(?, preferred_language),
         date_format = COALESCE(?, date_format), time_format = COALESCE(?, time_format),
         units = COALESCE(?, units), wake_up_time = COALESCE(?, wake_up_time),
         sleep_time = COALESCE(?, sleep_time), available_daily_hours = COALESCE(?, available_daily_hours),
         preferred_break_minutes = COALESCE(?, preferred_break_minutes), updated_at = ?
       WHERE user_id = ?`
    ).bind(
      bp.name,
      bp.timezone,
      bp.preferredLanguage ?? null,
      bp.dateFormat ?? null,
      bp.timeFormat ?? null,
      bp.units ?? null,
      bp.wakeUpTime ?? null,
      bp.sleepTime ?? null,
      bp.availableDailyHours ?? null,
      bp.preferredBreakMinutes ?? null,
      now,
      auth.userId
    )
  );

  // 2. Replace roles
  stmts.push(c.env.DB.prepare('DELETE FROM user_roles WHERE user_id = ?').bind(auth.userId));
  for (const r of data.roles) {
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO user_roles (id, user_id, role_key, custom_label, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).bind(generateUuid(), auth.userId, r.roleKey, r.customLabel ?? null, now, now)
    );
  }

  // 3. Student onboarding
  if (data.studentProfile) {
    const sp = data.studentProfile;
    const spId = generateUuid();
    stmts.push(c.env.DB.prepare('DELETE FROM study_subjects WHERE user_id = ?').bind(auth.userId));
    stmts.push(c.env.DB.prepare('DELETE FROM study_profiles WHERE user_id = ?').bind(auth.userId));
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO study_profiles (
           id, user_id, class_or_grade, board, custom_board, state_name, institution_name,
           exam_year, target_percentage, preparation_level, daily_study_hours, school_timings,
           coaching_timings, preferred_study_method, syllabus_notes, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        spId,
        auth.userId,
        sp.classOrGrade,
        sp.board,
        sp.customBoard ?? null,
        sp.stateName ?? null,
        sp.institutionName ?? null,
        sp.examYear ?? null,
        sp.targetPercentage ?? null,
        sp.preparationLevel ?? null,
        sp.dailyStudyHours ?? 4.0,
        sp.schoolTimings ?? null,
        sp.coachingTimings ?? null,
        sp.preferredStudyMethod ?? null,
        sp.syllabusNotes ?? null,
        now,
        now
      )
    );

    for (const sub of sp.subjects) {
      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO study_subjects (
             id, user_id, study_profile_id, subject_name, strength, target_percentage, syllabus_topics, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          generateUuid(),
          auth.userId,
          spId,
          sub.subjectName,
          sub.strength,
          sub.targetPercentage ?? null,
          sub.syllabusTopics ?? null,
          now,
          now
        )
      );
    }

    stmts.push(c.env.DB.prepare('DELETE FROM exam_schedules WHERE user_id = ?').bind(auth.userId));
    for (const ex of sp.exams) {
      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO exam_schedules (
             id, user_id, exam_name, subject, exam_date, exam_center, preparation_status,
             source_url, retrieved_at, verification_status, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          generateUuid(),
          auth.userId,
          ex.examName,
          ex.subject,
          ex.examDate,
          ex.examCenter ?? null,
          ex.preparationStatus,
          ex.sourceUrl || null,
          ex.sourceUrl ? now : null,
          ex.verificationStatus,
          now,
          now
        )
      );
    }
  }

  // 4. YouTube onboarding
  if (data.youtubeProfile) {
    const yt = data.youtubeProfile;
    stmts.push(c.env.DB.prepare('DELETE FROM youtube_profiles WHERE user_id = ?').bind(auth.userId));
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO youtube_profiles (
           id, user_id, channel_name, channel_url, content_niche, target_audience, video_language,
           content_format, live_stream_schedule, upload_frequency, current_subscribers, current_watch_hours,
           target_subscribers, target_watch_hours, monthly_income_goal, recording_time_minutes,
           editing_time_minutes, thumbnail_time_minutes, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        generateUuid(),
        auth.userId,
        yt.channelName,
        yt.channelUrl ?? null,
        yt.contentNiche ?? null,
        yt.targetAudience ?? null,
        yt.videoLanguage ?? null,
        yt.contentFormat,
        yt.liveStreamSchedule ?? null,
        yt.uploadFrequency ?? null,
        yt.currentSubscribers,
        yt.currentWatchHours,
        yt.targetSubscribers,
        yt.targetWatchHours,
        yt.monthlyIncomeGoal,
        yt.recordingTimeMinutes,
        yt.editingTimeMinutes,
        yt.thumbnailTimeMinutes,
        now,
        now
      )
    );
  }

  // 5. Business onboarding (supports multiple businesses)
  if (data.businessProfiles && data.businessProfiles.length > 0) {
    stmts.push(c.env.DB.prepare('DELETE FROM business_profiles WHERE user_id = ?').bind(auth.userId));
    for (const biz of data.businessProfiles) {
      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO business_profiles (
             id, user_id, business_name, business_type, industry, services_or_products,
             target_customers, current_stage, monthly_revenue_goal, current_revenue,
             working_hours, current_projects, deadlines, marketing_channels, main_challenges,
             created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          generateUuid(),
          auth.userId,
          biz.businessName,
          biz.businessType,
          biz.industry ?? null,
          biz.servicesOrProducts ?? null,
          biz.targetCustomers ?? null,
          biz.currentStage ?? null,
          biz.monthlyRevenueGoal,
          biz.currentRevenue,
          biz.workingHours ?? null,
          biz.currentProjects ?? null,
          biz.deadlines ?? null,
          biz.marketingChannels ?? null,
          biz.mainChallenges ?? null,
          now,
          now
        )
      );
    }
  }

  // 6. Mark onboarding complete
  stmts.push(
    c.env.DB.prepare('UPDATE users SET onboarding_completed = 1, updated_at = ? WHERE id = ?').bind(
      now,
      auth.userId
    )
  );

  await c.env.DB.batch(stmts);

  return c.json({ ok: true, onboardingCompleted: true });
});

export default profileRoutes;
