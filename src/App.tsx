/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { 
  Mic, 
  Play, 
  Square, 
  RotateCcw, 
  ChevronRight, 
  BookOpen, 
  Trophy, 
  Settings, 
  Volume2, 
  BarChart3, 
  Plus,
  CheckCircle2,
  AlertCircle,
  Clock,
  Flame,
  Search,
  Filter,
  ArrowLeft,
  Shuffle,
  Coins,
  LogOut,
  User as UserIcon
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from './lib/utils';
import { geminiService, VOICES } from './services/geminiService';
import { Accent, EvaluationResult, Exercise, Category, Difficulty, UserStats, Voice, ExerciseHistory } from './types';
import { EXERCISE_LIBRARY, CATEGORIES, DIFFICULTIES } from './library';
import ReactMarkdown from 'react-markdown';
import { authService } from './services/authService';
import { db } from './lib/firebase';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { User } from 'firebase/auth';
import Auth from './components/Auth';

// Chip system constants
const GUEST_CHIPS = 10;      // 1 free practice
const SIGNIN_CHIPS = 20;     // 2 practices on sign-in
const CHIPS_PER_PRACTICE = 10;

export default function App() {
  const [view, setView] = useState<'home' | 'library' | 'practice' | 'dashboard' | 'auth'>('home');
  const [user, setUser] = useState<User | null>(null);
  const [chips, setChips] = useState<number>(GUEST_CHIPS);
  const [selectedCategory, setSelectedCategory] = useState<Category | 'All'>('All');
  const [accent, setAccent] = useState<Accent>('American');
  const [difficulty, setDifficulty] = useState<Difficulty>('Beginner');
  const [currentExercise, setCurrentExercise] = useState<Exercise | null>(null);
  const [selectedVoice, setSelectedVoice] = useState<string>('am-male-1');
  const [loadingStates, setLoadingStates] = useState<{
    American: { phonetics: boolean; audio: boolean };
    British: { phonetics: boolean; audio: boolean };
  }>({
    American: { phonetics: false, audio: false },
    British: { phonetics: false, audio: false }
  });
  const [customText, setCustomText] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [isPlayingRecording, setIsPlayingRecording] = useState(false);
  const [evaluation, setEvaluation] = useState<EvaluationResult | null>(null);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speakingWordIndex, setSpeakingWordIndex] = useState<number | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  const [stats, setStats] = useState<UserStats>({
    streak: 0,
    totalExercises: 0,
    averageScore: 0,
    weakSounds: [],
    history: [],
    chips: GUEST_CHIPS
  });
  const [isCustomModalOpen, setIsCustomModalOpen] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [isRedirectingToStripe, setIsRedirectingToStripe] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const recordingAudioRef = useRef<HTMLAudioElement | null>(null);
  const lastSyncedStatsRef = useRef<UserStats | null>(null);

  // Auth listener
  useEffect(() => {
    // Process any pending Google redirect sign-in first
    authService.handleRedirectResult();

    const unsubscribe = authService.onAuthStateChange(async (newUser) => {
      setUser(newUser);
      if (newUser) {
        // Load stats from Firestore (includes chips)
        const userDoc = await getDoc(doc(db, 'users', newUser.uid));
        if (userDoc.exists()) {
          const userData = userDoc.data() as UserStats;
          // Ensure chips exists, default to SIGNIN_CHIPS if missing in Firestore
          const finalChips = userData.chips !== undefined ? userData.chips : SIGNIN_CHIPS;
          setStats({ ...userData, chips: finalChips });
          setChips(finalChips);
        } else {
          // New user
          const initialStats: UserStats = {
            streak: 0,
            totalExercises: 0,
            averageScore: 0,
            weakSounds: [],
            history: [],
            chips: SIGNIN_CHIPS
          };
          setStats(initialStats);
          setChips(SIGNIN_CHIPS);
          await setDoc(doc(db, 'users', newUser.uid), initialStats);
        }
      } else {
        // Guest mode
        const saved = localStorage.getItem('chips');
        const guestChips = saved ? parseInt(saved, 10) : GUEST_CHIPS;
        setChips(guestChips);
      }
    });
    return () => unsubscribe();
  }, []);

  // Global scroll to top on view change
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view]);

  // Sync stats to Firestore only when stats actually change
  useEffect(() => {
    if (!user) {
      localStorage.setItem('chips', chips.toString());
      return;
    }
    
    // Update local chips to match stats.chips
    if (stats.chips !== chips) {
      setChips(stats.chips);
    }
    
    // Don't sync if stats haven't actually changed
    if (lastSyncedStatsRef.current && JSON.stringify(stats) === JSON.stringify(lastSyncedStatsRef.current)) {
      return;
    }
    
    // Don't sync on initial load (when they're equal)
    if (!lastSyncedStatsRef.current) {
      lastSyncedStatsRef.current = stats;
      return;
    }

    lastSyncedStatsRef.current = stats;
    setDoc(doc(db, 'users', user.uid), stats, { merge: true });
  }, [stats, user]);

  // Close profile menu on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setShowProfileMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Logout
  const handleLogout = async () => {
    setChips(GUEST_CHIPS);
    localStorage.setItem('chips', GUEST_CHIPS.toString());
    setShowProfileMenu(false);
    await authService.logout();
  };

  const handleBuyCredits = async () => {
    if (!user) {
      setView('auth');
      return;
    }
    
    setIsRedirectingToStripe(true);
    try {
      const response = await fetch('/api/create-checkout-session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ uid: user.uid }),
      });
      
      const { url } = await response.json();
      if (url) {
        window.location.href = url;
      } else {
        throw new Error('Failed to create checkout session');
      }
    } catch (err) {
      console.error('Checkout error:', err);
      alert('Unable to start checkout. Please try again later.');
    } finally {
      setIsRedirectingToStripe(false);
    }
  };

  // Select random exercise
  const handleRandomExercise = () => {
    // Gate handled inside handleSelectExercise
    const randomIndex = Math.floor(Math.random() * EXERCISE_LIBRARY.length);
    handleSelectExercise(EXERCISE_LIBRARY[randomIndex]);
    window.scrollTo(0, 0);
  };

  // Handle Recording
  const startRecording = async () => {
    setMicError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (event) => {
        audioChunksRef.current.push(event.data);
      };

      mediaRecorder.onstop = () => {
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        setAudioBlob(blob);
        evaluateAudio(blob);
      };

      mediaRecorder.start();
      setIsRecording(true);
      setRecordingTime(0);
      timerRef.current = setInterval(() => {
        setRecordingTime(prev => prev + 1);
      }, 1000);
    } catch (err: unknown) {
      console.error("Error accessing microphone:", err);
      let errorMessage = "Unable to access microphone. Please try again.";
      
      if (err instanceof Error) {
        if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
          errorMessage = "Microphone access denied. Please enable microphone permissions in your browser settings.";
        } else if (err.name === 'NotFoundError') {
          errorMessage = "No microphone found. Please connect a microphone and try again.";
        } else if (err.name === 'NotReadableError') {
          errorMessage = "Microphone is in use by another application. Please close other apps using the microphone.";
        }
      }
      
      setMicError(errorMessage);
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      if (timerRef.current) clearInterval(timerRef.current);
      // Clean up the audio stream to release microphone
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(track => track.stop());
        streamRef.current = null;
      }
    }
  };

  const playRecording = () => {
    if (!audioBlob) return;
    
    // Stop any existing playback
    if (recordingAudioRef.current) {
      recordingAudioRef.current.pause();
      recordingAudioRef.current = null;
    }

    const audio = new Audio(URL.createObjectURL(audioBlob));
    recordingAudioRef.current = audio;
    setIsPlayingRecording(true);
    
    audio.onended = () => {
      setIsPlayingRecording(false);
      recordingAudioRef.current = null;
    };
    
    audio.play();
  };

  const stopRecordingPlayback = () => {
    if (recordingAudioRef.current) {
      recordingAudioRef.current.pause();
      recordingAudioRef.current = null;
      setIsPlayingRecording(false);
    }
  };

  const evaluateAudio = async (blob: Blob) => {
    if (!currentExercise) return;
    setIsEvaluating(true);
    try {
      const reader = new FileReader();
      reader.readAsDataURL(blob);
      reader.onloadend = async () => {
        const base64Audio = (reader.result as string).split(',')[1];
        const result = await geminiService.evaluatePronunciation(
          currentExercise.text,
          base64Audio,
          accent
        );
        setEvaluation(result);
        setIsEvaluating(false);
        
        // Update stats with real logic
        const now = new Date();
        const dateStr = now.toISOString();
        const todayStr = now.toDateString();
        
        const newHistory: ExerciseHistory = {
          id: 'session-' + dateStr,
          exerciseTitle: currentExercise.title,
          date: dateStr,
          score: result.overallScore,
          accent: accent,
          mispronouncedCount: result.mispronouncedWords.length
        };

        setStats(prev => {
          const updatedHistory = [newHistory, ...prev.history].slice(0, 50); // Keep last 50
          const totalExercises = updatedHistory.length;
          const averageScore = Math.round(
            updatedHistory.reduce((acc, curr) => acc + curr.score, 0) / totalExercises
          );

          // Streak logic
          let streak = prev.streak;
          const lastDate = prev.lastExerciseDate ? new Date(prev.lastExerciseDate).toDateString() : null;
          
          if (!lastDate) {
            streak = 1;
          } else if (lastDate !== todayStr) {
            const yesterday = new Date();
            yesterday.setDate(yesterday.getDate() - 1);
            if (lastDate === yesterday.toDateString()) {
              streak += 1;
            } else {
              streak = 1;
            }
          }

          // Weak Sounds Analysis
          const currentWeak: string[] = [];
          result.mispronouncedWords.forEach(w => {
            // Simple IPA difference extraction
            const correct = w.correctIPA.replace(/\//g, '');
            const user = w.userIPA.replace(/\//g, '');
            
            // Compare characters to find the "offending" sound
            // This is a heuristic: find the first character that differs
            for (let i = 0; i < Math.min(correct.length, user.length); i++) {
              if (correct[i] !== user[i]) {
                const sound = correct[i];
                if (sound && !/[\s\.,]/.test(sound)) {
                  currentWeak.push(sound);
                }
                break;
              }
            }
            
            // Fallback: if no IPA diff found or string too short, use first 2 chars of word
            if (currentWeak.length === 0) {
              currentWeak.push(w.word.length <= 3 ? w.word : w.word.substring(0, 2));
            }
          });

          const uniqueWeak = Array.from(new Set([...prev.weakSounds, ...currentWeak])).slice(0, 5);

          return {
            ...prev,
            totalExercises,
            averageScore,
            streak,
            history: updatedHistory,
            lastExerciseDate: dateStr,
            weakSounds: uniqueWeak
          };
        });

        setIsEvaluating(false);
      };
    } catch (err) {
      console.error("Evaluation error:", err);
      setIsEvaluating(false);
    }
  };

  const playAI = async () => {
    if (!currentExercise) return;
    
    // Check if we have pre-fetched audio for the current accent
    const preFetchedAudio = currentExercise.phonetics?.[accent]?.audio;
    
    setIsSpeaking(true);
    try {
      let base64Audio = preFetchedAudio;
      
      if (!base64Audio) {
        base64Audio = await geminiService.speak(currentExercise.text, accent, selectedVoice);
      }
      
      // Decode base64 to PCM
      const binaryString = atob(base64Audio);
      const len = binaryString.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }
      
      // Gemini TTS returns 16-bit linear PCM at 24kHz
      const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
      audioContextRef.current = audioContext;
      const audioBuffer = audioContext.createBuffer(1, len / 2, 24000);
      const channelData = audioBuffer.getChannelData(0);
      
      const view = new DataView(bytes.buffer);
      for (let i = 0; i < len / 2; i++) {
        // Read 16-bit signed integer and normalize to [-1, 1]
        channelData[i] = view.getInt16(i * 2, true) / 32768;
      }
      
      const source = audioContext.createBufferSource();
      source.buffer = audioBuffer;
      source.playbackRate.value = playbackRate;
      source.connect(audioContext.destination);
      source.onended = () => {
        setIsSpeaking(false);
        // Clean up audio context
        audioContext.close();
        audioContextRef.current = null;
      };
      source.start();
    } catch (err) {
      console.error("TTS error:", err);
      setIsSpeaking(false);
      // Clean up on error
      if (audioContextRef.current) {
        audioContextRef.current.close();
        audioContextRef.current = null;
      }
    }
  };

  const speakWord = async (word: string, wordIndex: number) => {
    if (speakingWordIndex === wordIndex) return;
    
    setSpeakingWordIndex(wordIndex);
    try {
      const maleVoiceId = accent === 'American' ? 'am-male-1' : 'br-male-1';
      const base64Audio = await geminiService.speak(word, accent, maleVoiceId);
      
      const binaryString = atob(base64Audio);
      const len = binaryString.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }
      
      const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
      const audioBuffer = audioContext.createBuffer(1, len / 2, 24000);
      const channelData = audioBuffer.getChannelData(0);
      
      const view = new DataView(bytes.buffer);
      for (let i = 0; i < len / 2; i++) {
        channelData[i] = view.getInt16(i * 2, true) / 32768;
      }
      
      const source = audioContext.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(audioContext.destination);
      source.onended = () => {
        setSpeakingWordIndex(null);
        audioContext.close();
      };
      source.start();
    } catch (err) {
      console.error("Word TTS error:", err);
      setSpeakingWordIndex(null);
    }
  };

  const fetchAccentData = async (ex: Exercise, targetAccent: Accent) => {
    setLoadingStates(prev => ({
      ...prev,
      [targetAccent]: { phonetics: true, audio: true }
    }));

    try {
      // Fetch Phonetics
      const phoneticsPromise = geminiService.generatePhonetics(ex.text, targetAccent);
      
      // Fetch Audio
      const audioPromise = geminiService.speak(ex.text, targetAccent);

      const [phonetics, audio] = await Promise.all([phoneticsPromise, audioPromise]);

      setCurrentExercise(prev => {
        if (!prev || prev.id !== ex.id) return prev;
        return {
          ...prev,
          phonetics: {
            ...prev.phonetics,
            [targetAccent]: {
              ipa: phonetics.ipa,
              simple: phonetics.simplePhonetic,
              audio: audio
            }
          }
        };
      });

      setLoadingStates(prev => ({
        ...prev,
        [targetAccent]: { phonetics: false, audio: false }
      }));
    } catch (err) {
      console.error(`Error fetching data for ${targetAccent}:`, err);
      setLoadingStates(prev => ({
        ...prev,
        [targetAccent]: { phonetics: false, audio: false }
      }));
    }
  };

  const handleSelectExercise = async (ex: Exercise) => {
    // Chip gate — deduct chips when a practice opens
    if (chips < CHIPS_PER_PRACTICE) {
      setView('auth');
      return;
    }
    
    if (user) {
      setStats(prev => ({ ...prev, chips: prev.chips - CHIPS_PER_PRACTICE }));
    } else {
      setChips(prev => {
        const newChips = prev - CHIPS_PER_PRACTICE;
        localStorage.setItem('chips', newChips.toString());
        return newChips;
      });
    }

    setCurrentExercise(ex);
    setEvaluation(null);
    setAudioBlob(null);
    setView('practice');
    setMicError(null);
    
    // Fetch for both accents in parallel
    fetchAccentData(ex, 'American');
    fetchAccentData(ex, 'British');
    window.scrollTo(0, 0);
  };

  const handleRetryFetch = () => {
    if (currentExercise) {
      fetchAccentData(currentExercise, accent);
    }
  };


  const handleCustomTextSubmit = async () => {
    if (!customText.trim() || loadingStates['American'].phonetics) return;
    
    const newEx: Exercise = {
      id: 'custom-' + Date.now(),
      title: 'Custom Practice',
      text: customText,
      category: 'Conversation',
      difficulty: 'Intermediate'
    };
    
    // Clear custom text after submission to prevent duplication issues
    setCustomText('');
    handleSelectExercise(newEx);
    window.scrollTo(0, 0);
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-[#1A1A1A] font-sans selection:bg-blue-100">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-white/70 backdrop-blur-xl border-b border-gray-100/50 px-6 py-4 flex items-center justify-between transition-all">
        <div className="flex items-center gap-3 cursor-pointer group" onClick={() => setView('home')}>
          <div className="w-11 h-11 bg-blue-600 rounded-2xl flex items-center justify-center text-white shadow-xl shadow-blue-500/20 group-hover:scale-105 transition-transform">
            <Volume2 size={26} strokeWidth={1.5} />
          </div>
          <span className="font-bold text-2xl tracking-tighter text-gray-900 group-hover:text-blue-600 transition-colors">EchoAccent</span>
        </div>
        
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 bg-orange-50/50 text-orange-600 px-3 py-1.5 rounded-full border border-orange-100 shadow-sm shadow-orange-500/5 transition-all">
            <Flame size={18} fill="currentColor" className="animate-pulse" />
            <span className="font-bold text-sm">{stats.streak} Day Streak</span>
          </div>

          {/* Chip counter */}
          <div className={cn(
            "flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-bold text-sm transition-all",
            chips <= 0
              ? "bg-red-50 text-red-500 border-red-100"
              : chips <= CHIPS_PER_PRACTICE
              ? "bg-amber-50 text-amber-600 border-amber-100"
              : "bg-emerald-50 text-emerald-600 border-emerald-100"
          )}>
            <Coins size={16} />
            <span>{chips} chips</span>
          </div>

          <button 
            onClick={() => {
              if (!user) {
                setView('auth');
              } else {
                setView('dashboard');
              }
            }}
            className="p-2 hover:bg-gray-100 rounded-full transition-colors"
          >
            <BarChart3 size={22} className="text-gray-600" />
          </button>
          
          {user ? (
            <div className="relative" ref={profileMenuRef}>
              <button
                onClick={() => setShowProfileMenu(prev => !prev)}
                className="w-9 h-9 bg-blue-600 rounded-full flex items-center justify-center text-white text-sm font-bold hover:bg-blue-700 transition-all shadow-md shadow-blue-200 ring-2 ring-white"
              >
                {user.email?.[0].toUpperCase() || 'U'}
              </button>

              <AnimatePresence>
                {showProfileMenu && (
                  <motion.div
                    initial={{ opacity: 0, y: -8, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -8, scale: 0.95 }}
                    transition={{ duration: 0.15 }}
                    className="absolute right-0 top-12 w-60 bg-white rounded-2xl shadow-2xl shadow-gray-200/80 border border-gray-100 overflow-hidden z-50"
                  >
                    {/* Profile info */}
                    <div className="px-4 py-3 border-b border-gray-50">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 bg-blue-600 rounded-full flex items-center justify-center text-white text-sm font-bold shrink-0">
                          {user.email?.[0].toUpperCase() || 'U'}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs text-gray-400 font-medium">Signed in as</p>
                          <p className="text-sm font-bold text-gray-900 truncate">{user.email}</p>
                        </div>
                      </div>
                    </div>
                    {/* Actions */}
                    <div className="p-2">
                      <button
                        onClick={() => { setView('dashboard'); setShowProfileMenu(false); }}
                        className="w-full flex items-center gap-2.5 px-3 py-2.5 text-gray-700 hover:bg-gray-50 rounded-xl text-sm font-bold transition-all"
                      >
                        <BarChart3 size={16} />
                        Dashboard
                      </button>
                      <button
                        onClick={handleLogout}
                        className="w-full flex items-center gap-2.5 px-3 py-2.5 text-red-500 hover:bg-red-50 rounded-xl text-sm font-bold transition-all"
                      >
                        <LogOut size={16} />
                        Sign Out
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ) : (
            <button 
              onClick={() => setView('auth')}
              className="px-4 py-2 bg-blue-600 text-white rounded-full text-xs font-bold hover:bg-blue-700 shadow-md shadow-blue-200 transition-all"
            >
              Sign In
            </button>
          )}
        </div>
      </header>

      <main className="max-w-4xl mx-auto p-4 pb-24">
        <AnimatePresence mode="wait">
          {/* Home View */}
          {view === 'home' && (
            <motion.div 
              key="home"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-12 py-8"
            >
              {/* Hero Section */}
              <section className="relative overflow-hidden bg-white rounded-[3rem] p-8 md:p-12 shadow-2xl shadow-blue-500/5 border border-blue-50/50">
                {/* Background accent */}
                <div className="absolute -top-24 -right-24 w-64 h-64 bg-blue-50 rounded-full blur-3xl opacity-50" />
                
                <div className="relative space-y-8">
                  <div className="space-y-4 max-w-2xl">
                    <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight text-gray-900 leading-tight">
                      Master Your <span className="text-blue-600">English Accent</span>
                    </h1>
                    <p className="text-gray-500 text-lg font-medium">
                      AI-powered pronunciation coaching with real-time feedback and phonetic analysis.
                    </p>
                  </div>

                  <div className="space-y-4">
                    <h3 className="font-bold text-sm text-gray-400 uppercase tracking-widest flex items-center gap-2">
                       <Plus size={16} /> Custom Practice
                    </h3>
                    <div className="relative group">
                      <textarea 
                        value={customText}
                        onChange={(e) => setCustomText(e.target.value)}
                        placeholder="Type or paste any text you want to practice..."
                        className="w-full p-6 bg-[#F8F9FA] border-2 border-transparent focus:border-blue-500/20 focus:bg-white rounded-[2rem] text-lg font-medium transition-all min-h-[160px] shadow-inner resize-none focus:ring-0"
                      />
                      <div className="absolute bottom-4 right-4 flex items-center gap-3">
                        <button 
                          type="button"
                          onClick={handleCustomTextSubmit}
                          disabled={!customText.trim() || loadingStates['American'].phonetics}
                          className="px-8 py-3 bg-blue-600 text-white rounded-2xl font-bold hover:bg-blue-700 shadow-xl shadow-blue-200 disabled:opacity-50 transition-all flex items-center gap-2 group"
                        >
                          {loadingStates['American'].phonetics ? (
                            <>
                              <RotateCcw className="animate-spin" size={20} />
                              <span>Analyzing...</span>
                            </>
                          ) : (
                            <>
                              <span>Start Practice</span>
                              <ChevronRight size={20} className="group-hover:translate-x-0.5 transition-transform" />
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </section>

              {/* Library Links */}
              <section className="space-y-6">
                <div className="flex items-center justify-between px-2">
                  <h2 className="text-2xl font-bold text-gray-900">Practice Library</h2>
                  <button 
                    onClick={() => setView('library')}
                    className="text-blue-600 font-bold text-sm hover:underline flex items-center gap-1"
                  >
                    View All <ChevronRight size={16} />
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <button 
                    onClick={() => setView('library')}
                    className="group p-6 bg-white border border-gray-100 rounded-3xl shadow-sm hover:shadow-xl hover:border-blue-200 transition-all text-left flex items-center gap-6"
                  >
                    <div className="w-16 h-16 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center shrink-0 group-hover:bg-blue-600 group-hover:text-white transition-colors">
                      <BookOpen size={32} />
                    </div>
                    <div>
                      <h4 className="font-bold text-xl">Curated Exercises</h4>
                      <p className="text-gray-500 text-sm">Browse 50+ selected paragraphs and conversations.</p>
                    </div>
                  </button>

                  <button 
                    onClick={handleRandomExercise}
                    className="group p-6 bg-white border border-gray-100 rounded-3xl shadow-sm hover:shadow-xl hover:border-purple-200 transition-all text-left flex items-center gap-6"
                  >
                    <div className="w-16 h-16 bg-purple-50 text-purple-600 rounded-2xl flex items-center justify-center shrink-0 group-hover:bg-purple-600 group-hover:text-white transition-colors">
                      <Shuffle size={32} />
                    </div>
                    <div>
                      <h4 className="font-bold text-xl">Surprise Me!</h4>
                      <p className="text-gray-500 text-sm">Jump straight into a random practice session.</p>
                    </div>
                  </button>
                </div>
              </section>

              {/* Daily Suggestions */}
              <section className="space-y-6">
                <h3 className="font-bold text-sm text-gray-400 uppercase tracking-widest px-2">Daily Suggestions</h3>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  {EXERCISE_LIBRARY.slice(0, 4).map(ex => (
                    <button 
                      key={ex.id}
                      onClick={() => handleSelectExercise(ex)}
                      className="p-5 bg-white border border-gray-100 rounded-[2rem] text-left hover:border-blue-400 hover:shadow-xl transition-all group"
                    >
                      <span className={cn(
                        "text-[10px] font-black px-2 py-0.5 rounded-full uppercase tracking-tighter mb-3 inline-block",
                        ex.difficulty === 'Beginner' ? "bg-green-50 text-green-600" : 
                        ex.difficulty === 'Intermediate' ? "bg-blue-50 text-blue-600" : "bg-red-50 text-red-600"
                      )}>{ex.difficulty}</span>
                      <h4 className="font-bold text-gray-900 group-hover:text-blue-600 transition-colors line-clamp-2">{ex.title}</h4>
                    </button>
                  ))}
                </div>
              </section>
            </motion.div>
          )}

          {/* Library View */}
          {view === 'library' && (
            <motion.div 
              key="library"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-6 py-6"
            >
              <div className="flex items-center gap-4">
                <button onClick={() => setView('home')} className="p-2 hover:bg-gray-100 rounded-full">
                  <ArrowLeft size={24} />
                </button>
                <h2 className="text-2xl font-bold">Practice Library</h2>
              </div>

              <div className="flex flex-wrap gap-2">
                <button 
                  onClick={() => setSelectedCategory('All')}
                  className={cn(
                    "px-6 py-2.5 rounded-2xl text-sm font-bold transition-all",
                    selectedCategory === 'All' 
                      ? "bg-blue-600 text-white shadow-xl shadow-blue-500/20" 
                      : "bg-white text-gray-500 border border-gray-100 hover:border-blue-200 hover:text-blue-600"
                  )}
                >
                  All
                </button>
                {CATEGORIES.map(cat => (
                  <button 
                    key={cat} 
                    onClick={() => setSelectedCategory(cat as Category)}
                    className={cn(
                      "px-6 py-2.5 rounded-2xl text-sm font-bold transition-all",
                      selectedCategory === cat 
                        ? "bg-blue-600 text-white shadow-xl shadow-blue-500/20" 
                        : "bg-white text-gray-500 border border-gray-100 hover:border-blue-200 hover:text-blue-600"
                    )}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-3">
                {EXERCISE_LIBRARY
                  .filter(ex => selectedCategory === 'All' || ex.category === selectedCategory)
                  .map(ex => (
                  <button 
                    key={ex.id}
                    onClick={() => handleSelectExercise(ex)}
                    className="p-5 bg-white border border-gray-100 rounded-2xl flex items-center justify-between hover:shadow-md transition-all group"
                  >
                    <div className="text-left">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-[10px] font-bold px-2 py-0.5 bg-gray-100 rounded-full uppercase tracking-tighter">{ex.category}</span>
                        <span className={cn(
                          "text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-tighter",
                          ex.difficulty === 'Beginner' ? "bg-green-50 text-green-600" : 
                          ex.difficulty === 'Intermediate' ? "bg-blue-50 text-blue-600" : "bg-red-50 text-red-600"
                        )}>{ex.difficulty}</span>
                      </div>
                      <h4 className="font-bold text-lg">{ex.title}</h4>
                      <p className="text-gray-400 text-sm line-clamp-1">{ex.text}</p>
                    </div>
                    <ChevronRight className="text-gray-300 group-hover:text-blue-500 group-hover:translate-x-1 transition-all" />
                  </button>
                ))}
              </div>
            </motion.div>
          )}

          {/* Practice View */}
          {view === 'practice' && currentExercise && (
            <motion.div 
              key="practice"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.05 }}
              className="space-y-6 py-4"
            >
              <div className="flex items-center justify-between flex-wrap gap-4">
                <div className="flex items-center gap-4">
                  <button onClick={() => setView('library')} className="p-2 hover:bg-gray-100 rounded-full transition-colors">
                    <ArrowLeft size={24} />
                  </button>

                  <div className="flex bg-gray-100 p-1 rounded-xl">
                    {(['American', 'British'] as Accent[]).map(a => (
                      <button 
                        key={a}
                        onClick={() => {
                          setAccent(a);
                          // Auto-select first voice of the new accent
                          const firstVoiceOfAccent = VOICES.find(v => v.accent === a);
                          if (firstVoiceOfAccent) setSelectedVoice(firstVoiceOfAccent.id);
                        }}
                        className={cn(
                          "px-4 py-1.5 rounded-lg text-sm font-bold transition-all",
                          accent === a ? "bg-white text-blue-600 shadow-sm" : "text-gray-500 hover:text-gray-700"
                        )}
                      >
                        {a}
                      </button>
                    ))}
                  </div>
                </div>
                
                <button 
                  onClick={() => setIsCustomModalOpen(true)}
                  className="flex items-center gap-2 px-4 py-2 bg-white border border-gray-100 rounded-xl shadow-sm hover:border-blue-200 hover:shadow-md transition-all group"
                  title="Practice custom text"
                >
                  <Plus size={20} className="text-gray-400 group-hover:text-blue-600 transition-colors" />
                  <span className="text-sm font-bold text-gray-500 group-hover:text-gray-700">New</span>
                </button>
              </div>

              {/* Exercise Card */}
              <div className="bg-white rounded-[3rem] p-10 shadow-2xl shadow-blue-500/5 border border-gray-100 space-y-10">
                <div className="space-y-2">
                  <h3 className="text-gray-400 font-bold text-xs uppercase tracking-widest">Original Text</h3>
                  <p className="text-2xl md:text-3xl font-bold leading-tight text-gray-900">
                    {currentExercise.text}
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-gray-50">
                  <div className="space-y-2">
                    <h3 className="text-gray-400 font-bold text-xs uppercase tracking-widest">Simple Phonetic ({accent})</h3>
                    <p className="text-lg font-medium text-blue-600 italic">
                      {loadingStates[accent].phonetics ? (
                        <span className="flex items-center gap-2 text-gray-400 animate-pulse">
                          <Clock size={16} /> Generating...
                        </span>
                      ) : currentExercise.phonetics?.[accent]?.simple ? (
                        currentExercise.phonetics[accent].simple
                      ) : (
                        <button 
                          onClick={handleRetryFetch}
                          className="flex items-center gap-1.5 text-red-500 hover:text-red-600 text-sm font-bold transition-colors"
                        >
                          <RotateCcw size={14} /> Failed to load. Retry?
                        </button>
                      )}
                    </p>
                  </div>
                  <div className="space-y-2">
                    <h3 className="text-gray-400 font-bold text-xs uppercase tracking-widest">IPA ({accent})</h3>
                    <p className="text-lg font-mono text-purple-600">
                      {loadingStates[accent].phonetics ? (
                        <span className="flex items-center gap-2 text-gray-400 animate-pulse">
                          <Clock size={16} /> Generating...
                        </span>
                      ) : currentExercise.phonetics?.[accent]?.ipa ? (
                        currentExercise.phonetics[accent].ipa
                      ) : (
                        <button 
                          onClick={handleRetryFetch}
                          className="flex items-center gap-1.5 text-red-500 hover:text-red-600 text-sm font-bold transition-colors"
                        >
                          <RotateCcw size={14} /> Not available. Retry?
                        </button>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 pt-4">
                  <button 
                    onClick={playAI}
                    disabled={isSpeaking || (loadingStates[accent].audio && !currentExercise.phonetics?.[accent]?.audio)}
                    className="flex items-center gap-2 px-6 py-3 bg-blue-600 text-white rounded-2xl font-bold hover:bg-blue-700 transition-all disabled:opacity-50"
                  >
                    {isSpeaking ? (
                      <RotateCcw className="animate-spin" size={20} />
                    ) : loadingStates[accent].audio && !currentExercise.phonetics?.[accent]?.audio ? (
                      <Clock className="animate-pulse" size={20} />
                    ) : (
                      <Play size={20} />
                    )}
                    {loadingStates[accent].audio && !currentExercise.phonetics?.[accent]?.audio ? "Preparing Voice..." : "Listen to AI"}
                  </button>
                  
                  <div className="flex items-center gap-2 bg-gray-50 p-1.5 rounded-xl">
                    {[0.5, 0.75, 1].map(rate => (
                      <button 
                        key={rate}
                        onClick={() => setPlaybackRate(rate)}
                        className={cn(
                          "px-3 py-1 rounded-lg text-xs font-bold transition-all",
                          playbackRate === rate ? "bg-white text-blue-600 shadow-sm" : "text-gray-500"
                        )}
                      >
                        {rate}x
                      </button>
                    ))}
                  </div>
                  
                  <select
                    value={selectedVoice}
                    onChange={(e) => {
                      setSelectedVoice(e.target.value);
                      setCurrentExercise(prev => {
                        if (!prev) return prev;
                        return {
                          ...prev,
                          phonetics: {
                            ...prev.phonetics,
                            [accent]: {
                              ...prev.phonetics?.[accent],
                              audio: undefined
                            }
                          }
                        };
                      });
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white border border-gray-300 text-gray-700 hover:border-blue-400 transition-all cursor-pointer"
                  >
                    {VOICES.filter(v => v.accent === accent).map(voice => (
                      <option key={voice.id} value={voice.id}>
                        {voice.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Recording Controls */}
              <div className="flex flex-col items-center py-8 gap-8">
                {micError && (
                  <div className="flex items-center gap-2 px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm max-w-md">
                    <AlertCircle size={18} />
                    <span>{micError}</span>
                    <button 
                      onClick={() => setMicError(null)} 
                      className="ml-2 text-red-500 hover:text-red-700 font-bold"
                    >
                      ✕
                    </button>
                  </div>
                )}
                {/* Recording Button - Center */}
                <div className="relative">
                  <AnimatePresence>
                    {isRecording && (
                      <motion.div 
                        initial={{ scale: 0.8, opacity: 0 }}
                        animate={{ scale: 1.5, opacity: 0.2 }}
                        exit={{ scale: 0.8, opacity: 0 }}
                        transition={{ repeat: Infinity, duration: 1.5 }}
                        className="absolute inset-0 bg-red-500 rounded-full"
                      />
                    )}
                  </AnimatePresence>
                  <button 
                    onClick={isRecording ? stopRecording : startRecording}
                    className={cn(
                      "relative z-10 w-20 h-20 rounded-full flex items-center justify-center text-white shadow-2xl transition-all active:scale-90",
                      isRecording ? "bg-gray-900" : "bg-red-600 hover:bg-red-700"
                    )}
                  >
                    {isRecording ? <Square size={32} /> : <Mic size={32} />}
                  </button>
                </div>
              </div>

              {isRecording ? (
                <div className="flex items-center justify-center gap-2 text-red-600 font-bold animate-pulse mb-4">
                  <div className="w-2 h-2 bg-red-600 rounded-full" />
                  <span>{Math.floor(recordingTime / 60)}:{(recordingTime % 60).toString().padStart(2, '0')}</span>
                </div>
              ) : audioBlob && !evaluation ? (
                <div className="flex items-center justify-center gap-3 mb-4">
                  <button 
                    onClick={isPlayingRecording ? stopRecordingPlayback : playRecording}
                    className="flex items-center gap-2 px-4 py-2 bg-purple-600 text-white rounded-xl font-semibold hover:bg-purple-700 transition-all"
                  >
                    {isPlayingRecording ? <Square size={18} /> : <Play size={18} />}
                    {isPlayingRecording ? 'Stop' : 'Play Recording'}
                  </button>
                </div>
              ) : (
                <p className="text-gray-500 font-medium text-center mb-4">Tap to record your pronunciation</p>
              )}

              {/* Evaluation Results */}
              {isEvaluating && (
                <div className="flex flex-col items-center gap-4 py-12">
                  <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
                  <p className="font-bold text-blue-600">AI is analyzing your voice...</p>
                </div>
              )}

              {evaluation && !isEvaluating && (
                <motion.div 
                  initial={{ opacity: 0, y: 30 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="space-y-8"
                >
                  {/* Scores Grid */}
                  <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                    {[
                      { label: 'Overall', score: evaluation.overallScore, color: 'blue' },
                      { label: 'Accent', score: evaluation.accentScore, color: 'purple' },
                      { label: 'Pronunciation', score: evaluation.pronunciationScore, color: 'green' },
                      { label: 'Fluency', score: evaluation.fluencyScore, color: 'orange' },
                      { label: 'Intonation', score: evaluation.intonationScore, color: 'pink' },
                    ].map(s => (
                      <div key={s.label} className="bg-white p-4 rounded-3xl border border-gray-100 text-center space-y-1 shadow-sm">
                        <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">{s.label}</span>
                        <div className={cn("text-3xl font-black", `text-${s.color}-600`)}>{s.score}</div>
                      </div>
                    ))}
                  </div>

                  {/* Feedback Section */}
                  <div className="bg-white rounded-[2.5rem] p-8 border border-gray-100 shadow-sm space-y-6">
                    <h3 className="text-xl font-bold flex items-center gap-2">
                      <CheckCircle2 className="text-green-500" />
                      Detailed Feedback
                    </h3>
                    
                    <div className="prose prose-blue max-w-none text-gray-600">
                      <ReactMarkdown>{evaluation.feedback}</ReactMarkdown>
                    </div>

                    {evaluation.mispronouncedWords.length > 0 && (
                      <div className="space-y-4 pt-4">
                        <h4 className="font-bold text-gray-900">Words to Improve</h4>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {evaluation.mispronouncedWords.map((w, i) => (
                            <div key={i} className="p-4 bg-red-50 rounded-2xl border border-red-100 space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-red-700 text-lg">{w.word}</span>
                                <div className="flex items-center gap-2">
                                  <button
                                    onClick={() => speakWord(w.word, i)}
                                    disabled={speakingWordIndex === i}
                                    className="p-2 bg-red-100 hover:bg-red-200 rounded-full transition-colors disabled:opacity-50"
                                    title="Listen to correct pronunciation"
                                  >
                                    {speakingWordIndex === i ? (
                                      <Volume2 size={18} className="text-red-600 animate-pulse" />
                                    ) : (
                                      <Volume2 size={18} className="text-red-600" />
                                    )}
                                  </button>
                                  <AlertCircle size={18} className="text-red-400" />
                                </div>
                              </div>
                              <div className="flex flex-col text-sm">
                                <span className="text-gray-500">Correct: <span className="font-mono text-green-600">{w.correctIPA}</span></span>
                                <span className="text-gray-500">You said: <span className="font-mono text-red-600">{w.userIPA}</span></span>
                              </div>
                              <p className="text-xs text-red-800 font-medium bg-white/50 p-2 rounded-lg">
                                {w.suggestion}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex justify-center pb-12">
                    <button 
                      onClick={() => setEvaluation(null)}
                      className="flex items-center gap-2 px-8 py-3 bg-gray-900 text-white rounded-2xl font-bold hover:bg-gray-800 transition-all"
                    >
                      <RotateCcw size={20} />
                      Try Again
                    </button>
                  </div>
                </motion.div>
              )}

              {/* Next Button - Quick jump to random exercise */}
              <div className="flex items-center justify-center pt-8 pb-12 border-t border-gray-50/50">
                <button 
                  onClick={handleRandomExercise}
                  className="flex items-center gap-3 px-8 py-4 bg-gray-900/5 hover:bg-gray-900/10 text-gray-900 rounded-3xl font-bold transition-all group scale-100 hover:scale-[1.02] active:scale-95"
                  title="Get a random sentence"
                >
                  <Shuffle size={20} className="text-blue-600 group-hover:rotate-12 transition-transform" />
                  <span>Practice Another</span>
                  <ChevronRight size={18} className="text-gray-400 group-hover:translate-x-1 transition-transform" />
                </button>
              </div>
            </motion.div>
          )}

          {/* Dashboard View */}
          {view === 'dashboard' && (
            <motion.div 
              key="dashboard"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-8 py-6"
            >
              <div className="flex items-center gap-4">
                <button onClick={() => setView('home')} className="p-2 hover:bg-gray-100 rounded-full">
                  <ArrowLeft size={24} />
                </button>
                <h2 className="text-2xl font-bold">Progress Dashboard</h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm space-y-2">
                  <span className="text-gray-400 font-bold text-xs uppercase">Total Exercises</span>
                  <div className="text-4xl font-black text-blue-600">{stats.totalExercises}</div>
                </div>
                <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm space-y-2">
                  <span className="text-gray-400 font-bold text-xs uppercase">Avg. Score</span>
                  <div className="text-4xl font-black text-green-600">{stats.averageScore}%</div>
                </div>
                <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm space-y-2">
                  <span className="text-gray-400 font-bold text-xs uppercase">Current Streak</span>
                  <div className="text-4xl font-black text-orange-600">{stats.streak} Days</div>
                </div>
              </div>

              {/* Score Trend Chart */}
              <div className="bg-white p-8 rounded-[2.5rem] border border-gray-100 shadow-sm space-y-6">
                <div className="flex items-center justify-between">
                  <h3 className="text-xl font-bold">Score Trend</h3>
                  <div className="text-sm font-bold text-blue-600 bg-blue-50 px-3 py-1 rounded-full">Last {stats.history.length > 0 ? stats.history.length : 0} sessions</div>
                </div>
                
                <div className="h-48 w-full">
                  {stats.history.length > 1 ? (
                    <svg viewBox="0 0 100 40" className="w-full h-full preserve-3d" preserveAspectRatio="none">
                      <defs>
                        <linearGradient id="chartGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#2563eb" stopOpacity="0.2" />
                          <stop offset="100%" stopColor="#2563eb" stopOpacity="0" />
                        </linearGradient>
                      </defs>
                      <path
                        d={`M 0 40 L 0 ${40 - (stats.history[stats.history.length-1].score / 2.5)} ${
                          stats.history.slice().reverse().map((h, i) => 
                            `L ${(i / (stats.history.length - 1)) * 100} ${40 - (h.score / 2.5)}`
                          ).join(' ')
                        } L 100 40 Z`}
                        fill="url(#chartGradient)"
                      />
                      <path
                        d={stats.history.slice().reverse().map((h, i) => 
                          `${i === 0 ? 'M' : 'L'} ${(i / (stats.history.length - 1)) * 100} ${40 - (h.score / 2.5)}`
                        ).join(' ')}
                        fill="none"
                        stroke="#2563eb"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  ) : (
                    <div className="h-full w-full flex items-center justify-center border-2 border-dashed border-gray-100 rounded-2xl text-gray-400 font-medium italic">
                      Collect more sessions to see your trend
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                {/* Weak Sounds */}
                <div className="bg-white p-8 rounded-[2.5rem] border border-gray-100 shadow-sm space-y-6">
                  <h3 className="text-xl font-bold">Weak Sounds</h3>
                  <p className="text-sm text-gray-500">Focus on these areas to improve:</p>
                  <div className="flex flex-wrap gap-2">
                    {stats.weakSounds.length > 0 ? (
                      stats.weakSounds.map(sound => (
                        <div key={sound} className="px-4 py-3 bg-red-50 border border-red-100 rounded-2xl text-center min-w-[80px]">
                          <div className="text-xl font-black text-red-600 uppercase">{sound}</div>
                        </div>
                      ))
                    ) : (
                      <p className="text-gray-400 italic text-sm">No weak sounds identified yet.</p>
                    )}
                  </div>
                  <button className="w-full py-4 bg-blue-600 text-white rounded-2xl font-bold hover:bg-blue-700 transition-all shadow-lg shadow-blue-200">
                    Start Targeted Drill
                  </button>
                </div>

                {/* Recent History */}
                <div className="bg-white p-8 rounded-[2.5rem] border border-gray-100 shadow-sm space-y-6">
                  <h3 className="text-xl font-bold">Recent Activity</h3>
                  <div className="space-y-4 max-h-[300px] overflow-y-auto pr-2 custom-scrollbar">
                    {stats.history.length > 0 ? (
                      stats.history.map(h => (
                        <div key={h.id} className="flex items-center justify-between p-4 bg-gray-50 rounded-2xl">
                          <div>
                            <h4 className="font-bold text-sm line-clamp-1">{h.exerciseTitle}</h4>
                            <div className="flex items-center gap-2 mt-1">
                              <span className="text-[10px] font-bold text-blue-600 uppercase tracking-tighter">{h.accent}</span>
                              <span className="text-[10px] text-gray-400">{new Date(h.date).toLocaleDateString()}</span>
                            </div>
                          </div>
                          <div className="text-lg font-black text-gray-900">{h.score}</div>
                        </div>
                      ))
                    ) : (
                      <p className="text-gray-400 italic text-sm text-center py-8">Your history is empty.</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Billing / Membership Section */}
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <h3 className="text-xl font-bold">Credits</h3>
                  <span className="text-xs font-bold px-2.5 py-1 bg-blue-50 text-blue-600 rounded-full border border-blue-100">Top Up</span>
                </div>
                <p className="text-sm text-gray-500">Get more chips to keep practicing your accent.</p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {/* Buy Credits */}
                  <button
                    onClick={handleBuyCredits}
                    disabled={isRedirectingToStripe}
                    className="group relative block w-full p-7 rounded-[2rem] border-2 border-gray-100 bg-white hover:border-blue-300 hover:shadow-xl hover:shadow-blue-500/10 transition-all overflow-hidden text-left disabled:opacity-70"
                  >
                    <div className="absolute -top-8 -right-8 w-32 h-32 bg-blue-50 rounded-full opacity-60 group-hover:opacity-100 transition-opacity" />
                    <div className="relative space-y-4">
                      <div className="w-11 h-11 bg-blue-100 rounded-2xl flex items-center justify-center text-2xl">
                        {isRedirectingToStripe ? <RotateCcw className="animate-spin text-blue-600" size={24} /> : "💎"}
                      </div>
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <h4 className="text-lg font-black text-gray-900">Buy Credits</h4>
                          <span className="text-[10px] font-black px-2 py-0.5 bg-blue-600 text-white rounded-full uppercase tracking-widest">500 Chips</span>
                        </div>
                        <p className="text-gray-500 text-sm font-medium">Perfect for serious learners. These chips never expire.</p>
                      </div>
                      <div className="flex items-end gap-1">
                        <span className="text-3xl font-black text-gray-900">£5</span>
                        <span className="text-gray-400 text-sm font-medium mb-1">one-time</span>
                      </div>
                      <div className="flex items-center gap-2 text-blue-600 font-bold text-sm group-hover:gap-3 transition-all">
                        <span>{isRedirectingToStripe ? "Redirecting..." : "Get started"}</span>
                        {!isRedirectingToStripe && <ChevronRight size={16} />}
                      </div>
                    </div>
                  </button>

                  {/* Premium Member */}
                  <div
                    className="group relative block p-7 rounded-[2rem] border-2 border-transparent bg-gradient-to-br from-gray-900 to-gray-800 hover:shadow-2xl hover:shadow-gray-900/20 transition-all overflow-hidden"
                  >
                    <div className="absolute -top-8 -right-8 w-32 h-32 bg-white/5 rounded-full" />
                    <div className="absolute -bottom-8 -left-8 w-32 h-32 bg-blue-600/10 rounded-full" />
                    <div className="relative space-y-4">
                      <div className="w-11 h-11 bg-white/10 rounded-2xl flex items-center justify-center text-2xl">👑</div>
                      <div>
                        <h4 className="text-lg font-black text-white mb-1">Subscriptions</h4>
                        <p className="text-gray-400 text-sm font-medium">Coming soon! Monthly plans for unlimited practice and priority feedback.</p>
                      </div>
                      <div className="flex items-end gap-1">
                        <span className="text-3xl font-black text-white">$12</span>
                        <span className="text-gray-400 text-sm font-medium mb-1">/month</span>
                      </div>
                      <div className="flex items-center gap-2 text-blue-400 font-bold text-sm group-hover:gap-3 transition-all">
                        <span>Stay tuned</span>
                        <ChevronRight size={16} />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Sign Out */}
              <div className="pt-2 pb-10 border-t border-gray-100">
                <button
                  onClick={handleLogout}
                  className="flex items-center gap-2 mt-6 text-gray-400 hover:text-red-500 text-sm font-bold transition-all"
                >
                  <LogOut size={16} />
                  Sign Out
                </button>
              </div>

            </motion.div>
          )}

          {/* Auth View */}
          {view === 'auth' && (
            <Auth 
              onSuccess={() => setView('home')} 
              onBack={chips >= CHIPS_PER_PRACTICE ? () => setView('home') : undefined}
            />
          )}
        </AnimatePresence>
      </main>

      {/* Bottom Nav (Mobile) */}
      <nav className="fixed bottom-0 left-0 right-0 bg-white/90 backdrop-blur-lg border-t border-gray-100 px-6 py-3 flex items-center justify-around md:hidden">
        <button onClick={() => setView('home')} className={cn("p-2 rounded-xl transition-all", view === 'home' ? "text-blue-600 bg-blue-50" : "text-gray-400")}>
          <Volume2 size={24} />
        </button>
        <button onClick={() => setView('library')} className={cn("p-2 rounded-xl transition-all", view === 'library' ? "text-blue-600 bg-blue-50" : "text-gray-400")}>
          <BookOpen size={24} />
        </button>
        <button 
          onClick={() => {
            if (!user) {
              setView('auth');
            } else {
              setView('dashboard');
            }
          }} 
          className={cn("p-2 rounded-xl transition-all", view === 'dashboard' ? "text-blue-600 bg-blue-50" : "text-gray-400")}
        >
          <BarChart3 size={24} />
        </button>
      </nav>

      {/* Custom Text Modal */}
      <AnimatePresence>
        {isCustomModalOpen && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsCustomModalOpen(false)}
              className="absolute inset-0 bg-gray-900/40 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="relative w-full max-w-lg bg-white rounded-[2.5rem] shadow-2xl p-8 space-y-6"
            >
              <div className="space-y-2">
                <h3 className="text-2xl font-bold text-gray-900">Custom Practice</h3>
                <p className="text-gray-500 font-medium">Type or paste the text you want to practice below.</p>
              </div>
              
              <textarea 
                value={customText}
                onChange={(e) => setCustomText(e.target.value)}
                placeholder="Enter text..."
                autoFocus
                className="w-full h-40 p-4 bg-gray-50 border-none rounded-2xl text-lg font-medium resize-none focus:ring-2 focus:ring-blue-100 transition-all"
              />

              <div className="flex gap-3">
                <button 
                  onClick={() => setIsCustomModalOpen(false)}
                  className="flex-1 py-4 bg-gray-100 text-gray-600 rounded-2xl font-bold hover:bg-gray-200 transition-all"
                >
                  Cancel
                </button>
                <button 
                  onClick={() => {
                    handleCustomTextSubmit();
                    setIsCustomModalOpen(false);
                  }}
                  disabled={!customText.trim()}
                  className="flex-[2] py-4 bg-blue-600 text-white rounded-2xl font-bold hover:bg-blue-700 shadow-lg shadow-blue-200 disabled:opacity-50 transition-all"
                >
                  Start Practice
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
