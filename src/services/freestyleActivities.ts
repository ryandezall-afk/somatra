import type React from 'react';
import {
  Activity,
  Bike,
  Brain,
  Compass,
  Dumbbell,
  Footprints,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { WorkoutCategory } from '../types/somatra';

export interface FreestyleActivityOption {
  id: string;
  label: string;
  subtitle: string;
  category: WorkoutCategory;
  kcalPerMin: number;
  intensity: number;
  icon: React.ComponentType<{ className?: string }>;
}

export const FREESTYLE_ACTIVITIES: FreestyleActivityOption[] = [
  {
    id: 'strength_gym',
    label: 'Strength / Gym',
    subtitle: 'Weights, hypertrophy & resistance',
    category: 'Strength',
    kcalPerMin: 7.4,
    intensity: 0.98,
    icon: Dumbbell,
  },
  {
    id: 'outdoor_run',
    label: 'Outdoor Run',
    subtitle: 'Road, trail & open-air pace',
    category: 'Cardio',
    kcalPerMin: 11.4,
    intensity: 1.12,
    icon: Footprints,
  },
  {
    id: 'indoor_run',
    label: 'Indoor Run',
    subtitle: 'Treadmill intervals & steady state',
    category: 'Cardio',
    kcalPerMin: 10.6,
    intensity: 1.08,
    icon: Activity,
  },
  {
    id: 'walk',
    label: 'Walk',
    subtitle: 'Zone 1–2 recovery & daily steps',
    category: 'Cardio',
    kcalPerMin: 4.8,
    intensity: 0.72,
    icon: Compass,
  },
  {
    id: 'cycling',
    label: 'Cycling',
    subtitle: 'Road, spin & cadence endurance',
    category: 'Cardio',
    kcalPerMin: 9.8,
    intensity: 1.05,
    icon: Bike,
  },
  {
    id: 'hiit',
    label: 'HIIT',
    subtitle: 'High-intensity circuits & bursts',
    category: 'HIIT',
    kcalPerMin: 12.2,
    intensity: 1.16,
    icon: Zap,
  },
  {
    id: 'yoga',
    label: 'Yoga',
    subtitle: 'Flow, balance & mobility work',
    category: 'Yoga',
    kcalPerMin: 3.9,
    intensity: 0.74,
    icon: Sparkles,
  },
  {
    id: 'meditation',
    label: 'Meditation',
    subtitle: 'Breathwork & nervous system calm',
    category: 'Meditation',
    kcalPerMin: 1.25,
    intensity: 0.54,
    icon: Brain,
  },
];

export function resolveFreestyleActivity(
  activityType?: string,
  workoutTitle?: string,
  category?: WorkoutCategory
): FreestyleActivityOption {
  if (activityType) {
    const exact = FREESTYLE_ACTIVITIES.find((a) => a.id === activityType);
    if (exact) return exact;
  }

  const titleLower = (workoutTitle ?? '').toLowerCase();
  if (titleLower.includes('walk')) {
    return FREESTYLE_ACTIVITIES.find((a) => a.id === 'walk')!;
  }
  if (titleLower.includes('outdoor run') || titleLower.includes('trail run')) {
    return FREESTYLE_ACTIVITIES.find((a) => a.id === 'outdoor_run')!;
  }
  if (titleLower.includes('indoor run') || titleLower.includes('treadmill')) {
    return FREESTYLE_ACTIVITIES.find((a) => a.id === 'indoor_run')!;
  }
  if (titleLower.includes('run')) {
    return FREESTYLE_ACTIVITIES.find((a) => a.id === 'outdoor_run')!;
  }
  if (titleLower.includes('cycl') || titleLower.includes('bike') || titleLower.includes('spin')) {
    return FREESTYLE_ACTIVITIES.find((a) => a.id === 'cycling')!;
  }
  if (titleLower.includes('hiit') || titleLower.includes('circuit')) {
    return FREESTYLE_ACTIVITIES.find((a) => a.id === 'hiit')!;
  }
  if (titleLower.includes('yoga') || titleLower.includes('mobility') || titleLower.includes('stretch')) {
    return FREESTYLE_ACTIVITIES.find((a) => a.id === 'yoga')!;
  }
  if (titleLower.includes('medit') || titleLower.includes('breath')) {
    return FREESTYLE_ACTIVITIES.find((a) => a.id === 'meditation')!;
  }
  if (titleLower.includes('strength') || titleLower.includes('gym') || titleLower.includes('lift')) {
    return FREESTYLE_ACTIVITIES.find((a) => a.id === 'strength_gym')!;
  }

  if (category) {
    const byCat = FREESTYLE_ACTIVITIES.find((a) => a.category === category);
    if (byCat) return byCat;
  }

  return FREESTYLE_ACTIVITIES[0];
}
