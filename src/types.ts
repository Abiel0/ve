export type Accent = 'American' | 'British';
export type Difficulty = 'Beginner' | 'Intermediate' | 'Advanced';
export type Category = 'Conversation' | 'Business' | 'Travel' | 'Storytelling' | 'Academic' | 'Pronunciation Challenges';

export type VoiceGender = 'male' | 'female';
export interface Voice {
  id: string;
  name: string;
  accent: Accent;
  gender: VoiceGender;
  voiceName: string;
}

export interface Exercise {
  id: string;
  title: string;
  text: string;
  category: Category;
  difficulty: Difficulty;
  phonetics?: {
    American?: { ipa: string; simple: string; audio?: string };
    British?: { ipa: string; simple: string; audio?: string };
  };
}

export interface EvaluationResult {
  overallScore: number;
  accentScore: number;
  pronunciationScore: number;
  fluencyScore: number;
  intonationScore: number;
  feedback: string;
  mispronouncedWords: {
    word: string;
    correctIPA: string;
    userIPA: string;
    suggestion: string;
  }[];
}

export interface ExerciseHistory {
  id: string;
  exerciseTitle: string;
  date: string; // ISO format
  score: number;
  accent: Accent;
  mispronouncedCount: number;
}

export interface UserStats {
  streak: number;
  totalExercises: number;
  averageScore: number;
  weakSounds: string[];
  history: ExerciseHistory[];
  lastExerciseDate?: string;
  chips: number;
}
