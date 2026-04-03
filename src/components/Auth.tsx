import React, { useState } from 'react';
import { 
  Mail, 
  Lock, 
  Github, 
  Chrome, 
  ArrowRight, 
  Loader2, 
  AlertCircle,
  Volume2,
  ChevronLeft
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { authService } from '../services/authService';
import { cn } from '../lib/utils';

interface AuthProps {
  onSuccess: () => void;
  onBack?: () => void;
}

export default function Auth({ onSuccess, onBack }: AuthProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      if (mode === 'login') {
        await authService.loginWithEmail(email, password);
      } else {
        await authService.registerWithEmail(email, password);
      }
      onSuccess();
    } catch (err: any) {
      setError(err.message || 'Authentication failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleAuth = () => {
    // Must NOT await or set state before calling — browser treats popup
    // as a direct user gesture only if fired synchronously from onClick
    setError(null);
    setLoading(true);
    authService.loginWithGoogle()
      .then(() => {
        onSuccess();
      })
      .catch((err: any) => {
        // If redirect was initiated (popup blocked), loginWithGoogle returns null — ignore
        if (err) {
          setError(err.message || 'Google sign-in failed. Please try email instead.');
        }
      })
      .finally(() => {
        setLoading(false);
      });
  };

  return (
    <div className="fixed inset-0 z-[100] bg-white flex flex-col items-center p-6 sm:p-12 overflow-y-auto">
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md space-y-8 my-auto"
      >
        {/* Logo & Back */}
        <div className="flex flex-col items-center text-center space-y-4">
          <div className="flex items-center gap-2">
            <div className="w-12 h-12 bg-blue-600 rounded-2xl flex items-center justify-center text-white shadow-xl shadow-blue-200">
              <Volume2 size={28} strokeWidth={1.5} />
            </div>
            <span className="font-bold text-3xl tracking-tight text-gray-900">EchoAccent</span>
          </div>
          
          <div className="space-y-2">
            <h1 className="text-3xl font-extrabold text-gray-900">
              {mode === 'login' ? 'Welcome Back' : 'Join EchoAccent'}
            </h1>
            <p className="text-gray-500 font-medium max-w-[280px] mx-auto">
              {mode === 'login' 
                ? 'Sign in to save your progress and sync across devices.' 
                : 'Create an account to start your personalized accent coaching.'}
            </p>
          </div>
        </div>

        {/* Auth Card */}
        <div className="bg-white p-2 rounded-[2.5rem] border border-gray-100 shadow-2xl shadow-blue-900/10 space-y-4">
          {/* Social Auth */}
          <button 
            onClick={handleGoogleAuth}
            disabled={loading}
            className="w-full flex items-center justify-center gap-3 py-4 px-6 bg-white border border-gray-200 rounded-[1.5rem] font-bold text-gray-700 hover:bg-gray-50 hover:border-blue-200 transition-all group disabled:opacity-50"
          >
            {loading ? (
              <span className="flex items-center gap-2 text-blue-600">
                <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z"/>
                </svg>
                Redirecting to Google...
              </span>
            ) : (
              <>
                <div className="w-6 h-6 bg-white rounded-full flex items-center justify-center shadow-sm border border-gray-100">
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05"/>
                    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                  </svg>
                </div>
                <span>Continue with Google</span>
              </>
            )}
          </button>

          <div className="relative py-2">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t border-gray-100"></span>
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-white px-4 text-gray-400 font-bold tracking-widest">Or with email</span>
            </div>
          </div>

          {/* Email Form */}
          <form onSubmit={handleEmailAuth} className="space-y-3 p-4">
            <div className="space-y-1">
              <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-3">Email Address</label>
              <div className="relative group">
                <div className="absolute inset-y-0 left-4 flex items-center pointer-events-none text-gray-400 group-focus-within:text-blue-600 transition-colors">
                  <Mail size={18} />
                </div>
                <input 
                  type="email" 
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full h-14 pl-12 pr-4 bg-gray-50 border-none rounded-2xl font-medium focus:ring-2 focus:ring-blue-100 transition-all text-gray-900"
                  required
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-3">Password</label>
              <div className="relative group">
                <div className="absolute inset-y-0 left-4 flex items-center pointer-events-none text-gray-400 group-focus-within:text-blue-600 transition-colors">
                  <Lock size={18} />
                </div>
                <input 
                  type="password" 
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full h-14 pl-12 pr-4 bg-gray-50 border-none rounded-2xl font-medium focus:ring-2 focus:ring-blue-100 transition-all text-gray-900"
                  required
                />
              </div>
            </div>

            <AnimatePresence>
              {error && (
                <motion.div 
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="flex items-center gap-2 p-3 bg-red-50 text-red-600 rounded-xl text-xs font-bold border border-red-100 mt-2"
                >
                  <AlertCircle size={14} />
                  <span>{error}</span>
                </motion.div>
              )}
            </AnimatePresence>

            <button 
              type="submit"
              disabled={loading}
              className="w-full h-14 bg-gray-900 text-white rounded-2xl font-bold hover:bg-gray-800 transition-all flex items-center justify-center gap-2 disabled:opacity-50 mt-6 shadow-lg shadow-gray-200"
            >
              {loading ? (
                <Loader2 className="animate-spin" size={20} />
              ) : (
                <>
                  <span>{mode === 'login' ? 'Sign In' : 'Create Account'}</span>
                  <ArrowRight size={18} />
                </>
              )}
            </button>
          </form>
        </div>

        {/* Toggle Mode */}
        <div className="text-center">
          <button 
            onClick={() => setMode(prev => prev === 'login' ? 'signup' : 'login')}
            className="text-sm font-bold text-gray-500 hover:text-blue-600 transition-all"
          >
            {mode === 'login' ? "Don't have an account? Sign Up" : "Already have an account? Log In"}
          </button>
        </div>

        {onBack && (
          <div className="text-center pt-4">
            <button 
              onClick={onBack}
              className="flex items-center justify-center gap-1 mx-auto text-xs font-bold text-gray-400 hover:text-gray-600 transition-all"
            >
              <ChevronLeft size={14} />
              <span>Back to Demo</span>
            </button>
          </div>
        )}
      </motion.div>

      {/* Background Decor */}
      <div className="fixed -bottom-32 -left-32 w-96 h-96 bg-blue-50/50 rounded-full blur-3xl pointer-events-none -z-10" />
      <div className="fixed -top-32 -right-32 w-96 h-96 bg-purple-50/50 rounded-full blur-3xl pointer-events-none -z-10" />
    </div>
  );
}
