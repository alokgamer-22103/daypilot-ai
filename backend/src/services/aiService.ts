import { z } from 'zod';
import { formatMinutesToHHMM, parseHHMMToMinutes } from '../utils/time';

export const generatedTaskSchema = z.object({
  title: z.string().min(1).max(200),
  category: z.enum(['study', 'youtube', 'business', 'personal', 'other']),
  description: z.string().max(1000).default(''),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  durationMinutes: z.number().int().min(5).max(480),
  priority: z.enum(['low', 'medium', 'high', 'urgent']),
  isBreakOrMeal: z.boolean().default(false),
  actionSteps: z.array(z.string().max(200)).default([]),
  relatedGoal: z.string().max(200).optional(),
});

export const generatedPlanSchema = z.object({
  priorityExplanation: z.string().min(1).max(1500),
  tasks: z.array(generatedTaskSchema).min(1),
});

export type GeneratedPlan = z.infer<typeof generatedPlanSchema>;
export type GeneratedTask = z.infer<typeof generatedTaskSchema>;

export interface PlannerContextInput {
  localDate: string;
  userName: string;
  wakeUpTime: string;
  sleepTime: string;
  availableHours: number;
  preferredBreakMinutes: number;
  energyLevel: 'low' | 'medium' | 'high';
  mood: string;
  roles: string[];
  weakSubjects: string[];
  strongSubjects: string[];
  upcomingExams: Array<{ examName: string; subject: string; examDate: string }>;
  youtubeChannel?: { channelName: string; contentFormat: string } | null;
  businesses: Array<{ businessName: string; businessType: string }>;
  tomorrowGoals: Array<{ id: string; title: string; category: string }>;
  unfinishedTasks: Array<{ title: string; category: string; durationMinutes: number }>;
  fixedCommitments: Array<{ title: string; startTime: string; endTime: string; category: string }>;
  customFocusNote?: string;
}

/**
 * Generates a realistic, non-overlapping schedule within available hours using deterministic rules.
 * Used when no external AI provider is configured, or as a safe fallback if an AI call fails.
 */
export function generateRuleBasedPlan(input: PlannerContextInput): GeneratedPlan {
  const wakeMin = parseHHMMToMinutes(input.wakeUpTime);
  const sleepMinRaw = parseHHMMToMinutes(input.sleepTime);
  const sleepMin = sleepMinRaw <= wakeMin ? sleepMinRaw + 1440 : sleepMinRaw;
  const maxWorkMinutes = Math.max(60, Math.round(input.availableHours * 60));

  const tasks: GeneratedTask[] = [];
  const occupied: Array<{ start: number; end: number }> = [];

  // 1. Place fixed commitments first
  for (const fc of input.fixedCommitments) {
    const s = parseHHMMToMinutes(fc.startTime);
    const e = parseHHMMToMinutes(fc.endTime);
    if (e > s) {
      occupied.push({ start: s, end: e });
      tasks.push({
        title: fc.title,
        category: (fc.category as GeneratedTask['category']) || 'personal',
        description: 'Fixed schedule commitment',
        startTime: fc.startTime,
        endTime: fc.endTime,
        durationMinutes: e - s,
        priority: 'high',
        isBreakOrMeal: false,
        actionSteps: ['Prepare 5 minutes ahead', 'Complete committed session'],
      });
    }
  }

  const findFreeSlot = (startSearch: number, duration: number): number | null => {
    let cursor = startSearch;
    while (cursor + duration <= sleepMin - 30) {
      const conflict = occupied.find((o) => cursor < o.end && cursor + duration > o.start);
      if (!conflict) return cursor;
      cursor = conflict.end + 5;
    }
    return null;
  };

  const placeBlock = (
    preferredStart: number,
    duration: number,
    task: Omit<GeneratedTask, 'startTime' | 'endTime' | 'durationMinutes'>
  ): boolean => {
    const slot = findFreeSlot(preferredStart, duration);
    if (slot === null) return false;
    occupied.push({ start: slot, end: slot + duration });
    tasks.push({
      ...task,
      startTime: formatMinutesToHHMM(slot),
      endTime: formatMinutesToHHMM(slot + duration),
      durationMinutes: duration,
    });
    return true;
  };

  // 2. Morning routine & Breakfast
  let cursor = wakeMin + 15;
  placeBlock(cursor, 30, {
    title: 'Breakfast & Hydration',
    category: 'personal',
    description: 'Fuel up before deep work.',
    priority: 'medium',
    isBreakOrMeal: true,
    actionSteps: ['Healthy breakfast', 'Drink water'],
  });
  cursor += 35;

  let scheduledWorkMinutes = 0;
  const blockLen = input.energyLevel === 'low' ? 45 : input.energyLevel === 'high' ? 75 : 60;
  const breakLen = Math.max(5, Math.min(30, input.preferredBreakMinutes));

  const candidateQueue: Array<{
    title: string;
    category: GeneratedTask['category'];
    description: string;
    priority: GeneratedTask['priority'];
    actionSteps: string[];
    relatedGoal?: string;
  }> = [];

  // Prioritize tomorrow's goals
  for (const g of input.tomorrowGoals) {
    candidateQueue.push({
      title: g.title,
      category: (g.category as GeneratedTask['category']) || 'personal',
      description: 'Planned goal carried into today.',
      priority: 'high',
      actionSteps: ['Break into first 15-min milestone', 'Execute without distractions'],
      relatedGoal: g.title,
    });
  }

  // Student blocks
  if (input.roles.includes('student')) {
    const topWeak = input.weakSubjects[0];
    const nextExam = input.upcomingExams[0];
    if (topWeak) {
      candidateQueue.push({
        title: `${topWeak} Deep Practice`,
        category: 'study',
        description: `Focused practice on weak subject${nextExam ? ` ahead of ${nextExam.examName}` : ''}.`,
        priority: 'urgent',
        actionSteps: ['Review core formulas/notes', 'Solve 10 practice problems', 'Log mistakes'],
      });
    }
    candidateQueue.push({
      title: 'Active Recall & Revision',
      category: 'study',
      description: 'Consolidate today’s concepts using spaced repetition.',
      priority: 'high',
      actionSteps: ['Summarize key concepts', 'Self-quiz without notes'],
    });
  }

  // YouTube blocks
  if (input.roles.includes('youtuber') || input.roles.includes('content_creator')) {
    candidateQueue.push({
      title: `${input.youtubeChannel?.channelName ?? 'YouTube'} Scripting & Hooks`,
      category: 'youtube',
      description: 'Outline video structure, hook, and key talking points.',
      priority: 'high',
      actionSteps: ['Draft 3 title/thumbnail ideas', 'Write intro hook', 'Outline main segments'],
    });
    candidateQueue.push({
      title: 'Recording / Editing Sprint',
      category: 'youtube',
      description: 'Produce and polish video assets.',
      priority: 'medium',
      actionSteps: ['Record A-roll / gameplay', 'Rough cut & pacing check'],
    });
  }

  // Business blocks
  if (input.roles.includes('business_owner') || input.roles.includes('freelancer')) {
    const bizName = input.businesses[0]?.businessName ?? 'Business';
    candidateQueue.push({
      title: `${bizName}: Client Follow-ups & Sales`,
      category: 'business',
      description: 'Advance active leads, client deliverables, and revenue tasks.',
      priority: 'high',
      actionSteps: ['Reply to priority messages', 'Follow up with 3 leads', 'Update tracker'],
    });
    candidateQueue.push({
      title: `${bizName}: Product / Operations Work`,
      category: 'business',
      description: 'Core build, website update, or service delivery.',
      priority: 'medium',
      actionSteps: ['Ship highest-leverage deliverable', 'Verify quality'],
    });
  }

  // Unfinished carryover
  for (const u of input.unfinishedTasks.slice(0, 2)) {
    candidateQueue.push({
      title: u.title,
      category: (u.category as GeneratedTask['category']) || 'personal',
      description: 'Carried over from previous unfinished tasks.',
      priority: 'medium',
      actionSteps: ['Finish remaining steps'],
    });
  }

  if (candidateQueue.length === 0) {
    candidateQueue.push(
      {
        title: 'Top Priority Deep Work',
        category: 'personal',
        description: 'Focus on your single most important outcome today.',
        priority: 'high',
        actionSteps: ['Define done state', 'Work distraction-free'],
      },
      {
        title: 'Admin & Communications',
        category: 'personal',
        description: 'Clear messages, planning, and errands.',
        priority: 'medium',
        actionSteps: ['Batch replies', 'Organize workspace'],
      }
    );
  }

  let placedCount = 0;
  for (const item of candidateQueue) {
    if (scheduledWorkMinutes + blockLen > maxWorkMinutes) break;

    // Insert lunch around 13:00 if crossing midday
    if (cursor >= 12 * 60 + 30 && cursor <= 14 * 60 && !tasks.some((t) => t.title === 'Lunch Break')) {
      if (placeBlock(cursor, 45, {
        title: 'Lunch Break',
        category: 'personal',
        description: 'Midday meal and screen break.',
        priority: 'medium',
        isBreakOrMeal: true,
        actionSteps: ['Eat away from desk', 'Short walk'],
      })) {
        cursor += 50;
      }
    }

    if (placeBlock(cursor, blockLen, { ...item, isBreakOrMeal: false })) {
      scheduledWorkMinutes += blockLen;
      placedCount += 1;
      cursor += blockLen + 5;

      // Add recovery break
      if (placedCount % 2 === 1 && scheduledWorkMinutes + breakLen <= maxWorkMinutes) {
        if (placeBlock(cursor, breakLen, {
          title: 'Recharge Break',
          category: 'personal',
          description: 'Step away, stretch, and hydrate.',
          priority: 'low',
          isBreakOrMeal: true,
          actionSteps: ['Stretch', 'Rest eyes'],
        })) {
          cursor += breakLen + 5;
        }
      }
    }
  }

  // Sort chronologically
  tasks.sort((a, b) => parseHHMMToMinutes(a.startTime) - parseHHMMToMinutes(b.startTime));

  const explanationParts = [
    `Built around ${input.availableHours}h available with ${input.energyLevel} energy.`,
  ];
  if (input.weakSubjects.length > 0) {
    explanationParts.push(`Prioritized ${input.weakSubjects[0]} earlier in the day for higher retention.`);
  }
  if (input.tomorrowGoals.length > 0) {
    explanationParts.push(`Included ${input.tomorrowGoals.length} goal(s) you set for today.`);
  }
  if (input.fixedCommitments.length > 0) {
    explanationParts.push(`Preserved ${input.fixedCommitments.length} fixed commitment(s) without overlap.`);
  }

  return {
    priorityExplanation: explanationParts.join(' '),
    tasks,
  };
}

export async function generatePlanWithProvider(
  provider: string,
  apiKey: string | null,
  modelName: string | null,
  localEndpoint: string | null,
  input: PlannerContextInput
): Promise<{ plan: GeneratedPlan; source: string }> {
  if (provider === 'none' || provider === 'manual' || (!apiKey && provider !== 'local')) {
    return { plan: generateRuleBasedPlan(input), source: 'rule_based' };
  }

  const systemPrompt = `You are DayPilot AI, an expert personal productivity planner.
Return ONLY valid JSON matching:
{
  "priorityExplanation": "string",
  "tasks": [
    {
      "title": "string",
      "category": "study|youtube|business|personal|other",
      "description": "string",
      "startTime": "HH:MM",
      "endTime": "HH:MM",
      "durationMinutes": number,
      "priority": "low|medium|high|urgent",
      "isBreakOrMeal": boolean,
      "actionSteps": ["string"]
    }
  ]
}
Rules:
- Never schedule overlapping tasks.
- Respect fixedCommitments exact times.
- Total non-break task duration must not exceed ${Math.round(input.availableHours * 60)} minutes.
- Include breaks and meals.`;

  const userPrompt = JSON.stringify(input);

  try {
    let rawJsonText = '';

    if (provider === 'gemini' && apiKey) {
      const model = modelName || 'gemini-2.0-flash';
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: `${systemPrompt}\n\nContext:\n${userPrompt}` }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.4 },
          }),
        }
      );
      if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      rawJsonText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    } else if (provider === 'openai' && apiKey) {
      const model = modelName || 'gpt-4o-mini';
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
      if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}`);
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      rawJsonText = data.choices?.[0]?.message?.content ?? '';
    } else if (provider === 'local' && localEndpoint) {
      const res = await fetch(localEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: modelName || 'llama3',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          stream: false,
        }),
      });
      if (!res.ok) throw new Error(`Local AI HTTP ${res.status}`);
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        message?: { content?: string };
      };
      rawJsonText = data.choices?.[0]?.message?.content ?? data.message?.content ?? '';
    }

    const parsed = generatedPlanSchema.safeParse(JSON.parse(rawJsonText));
    if (parsed.success && !hasOverlappingTasks(parsed.data.tasks)) {
      return { plan: parsed.data, source: provider };
    }
  } catch {
    // Fall back safely to deterministic rule-based schedule
  }

  return { plan: generateRuleBasedPlan(input), source: 'rule_based_fallback' };
}

export function hasOverlappingTasks(tasks: Array<{ startTime: string; endTime: string }>): boolean {
  const ranges = tasks
    .map((t) => ({ s: parseHHMMToMinutes(t.startTime), e: parseHHMMToMinutes(t.endTime) }))
    .filter((r) => r.e > r.s)
    .sort((a, b) => a.s - b.s);

  for (let i = 1; i < ranges.length; i++) {
    if (ranges[i]!.s < ranges[i - 1]!.e) return true;
  }
  return false;
}

export async function testAiProviderConnection(
  provider: string,
  apiKey: string | null,
  localEndpoint: string | null
): Promise<{ ok: boolean; status: string; models?: string[]; error?: string }> {
  if (provider === 'none' || provider === 'manual') {
    return { ok: true, status: 'Rule-based / manual mode active' };
  }

  try {
    if (provider === 'gemini') {
      if (!apiKey) return { ok: false, status: 'missing_key', error: 'Gemini API key is required.' };
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`
      );
      if (!res.ok) {
        return { ok: false, status: 'error', error: `Gemini returned HTTP ${res.status}` };
      }
      const json = (await res.json()) as { models?: Array<{ name: string }> };
      const models = (json.models ?? [])
        .map((m) => m.name.replace('models/', ''))
        .filter((n) => n.includes('gemini'))
        .slice(0, 12);
      return { ok: true, status: 'connected', models };
    }

    if (provider === 'openai') {
      if (!apiKey) return { ok: false, status: 'missing_key', error: 'OpenAI API key is required.' };
      const res = await fetch('https://api.openai.com/v1/models', {
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      if (!res.ok) {
        return { ok: false, status: 'error', error: `OpenAI returned HTTP ${res.status}` };
      }
      return { ok: true, status: 'connected', models: ['gpt-4o-mini', 'gpt-4o'] };
    }

    if (provider === 'local') {
      if (!localEndpoint) {
        return { ok: false, status: 'missing_endpoint', error: 'Local AI endpoint URL is required.' };
      }
      const res = await fetch(localEndpoint, { method: 'GET' });
      return { ok: res.ok, status: res.ok ? 'connected' : `HTTP ${res.status}` };
    }
  } catch (err) {
    return {
      ok: false,
      status: 'unreachable',
      error: err instanceof Error ? err.message : 'Connection failed',
    };
  }

  return { ok: false, status: 'unsupported', error: 'Unsupported provider' };
}
