import { 
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  signOut, 
  onAuthStateChanged,
  User
} from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';

export const authService = {
  loginWithGoogle: async () => {
    try {
      // Try popup first — most seamless UX
      const result = await signInWithPopup(auth, googleProvider);
      return result.user;
    } catch (error: any) {
      if (error?.code === 'auth/popup-blocked' || error?.code === 'auth/popup-cancelled-by-user') {
        // Browser blocked popup — fall back to redirect flow
        sessionStorage.setItem('googleRedirectPending', '1');
        await signInWithRedirect(auth, googleProvider);
        return null;
      }
      console.error('Error signing in with Google:', error);
      throw error;
    }
  },

  // Call on app mount to finish any pending redirect sign-in
  handleRedirectResult: async (): Promise<User | null> => {
    if (!sessionStorage.getItem('googleRedirectPending')) return null;
    try {
      const result = await getRedirectResult(auth);
      sessionStorage.removeItem('googleRedirectPending');
      return result?.user ?? null;
    } catch (error: any) {
      sessionStorage.removeItem('googleRedirectPending');
      if (error?.code !== 'auth/no-auth-event') {
        console.error('Redirect result error:', error);
      }
      return null;
    }
  },

  loginWithEmail: async (email: string, pass: string) => {
    try {
      const result = await signInWithEmailAndPassword(auth, email, pass);
      return result.user;
    } catch (error) {
      console.error('Error signing in with Email:', error);
      throw error;
    }
  },

  registerWithEmail: async (email: string, pass: string) => {
    try {
      const result = await createUserWithEmailAndPassword(auth, email, pass);
      return result.user;
    } catch (error) {
      console.error('Error registering with Email:', error);
      throw error;
    }
  },

  logout: async () => {
    try {
      await signOut(auth);
    } catch (error) {
      console.error('Error signing out:', error);
      throw error;
    }
  },

  onAuthStateChange: (callback: (user: User | null) => void) => {
    return onAuthStateChanged(auth, callback);
  }
};
