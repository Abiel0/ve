import { GoogleGenAI, Modality, Type } from "@google/genai";
import { Accent, EvaluationResult, Exercise, Voice } from "../types";

// Retry configuration
const MAX_RETRIES = 5;
const INITIAL_DELAY_MS = 1000;

// Check if error is a retryable API error (503 - high demand)
const isRetryableError = (error: any): boolean => {
  if (!error) return false;
  
  // Get all possible places for error info
  const message = error.message || "";
  const code = error.error?.code || error.code || (typeof error.status === 'number' ? error.status : undefined);
  const status = error.status || error.error?.status || "";
  
  // Handle error from GoogleGenAI SDK and standard retryable codes
  // 503: Service Unavailable, 429: Too Many Requests, 504: Gateway Timeout
  if (code === 503 || code === "503" || code === 429 || code === "429" || code === 504 || code === "504") return true;
  
  // Handle standard status strings
  const retryableStatuses = ['UNAVAILABLE', 'RESOURCE_EXHAUSTED', 'DEADLINE_EXCEEDED', 'INTERNAL'];
  if (retryableStatuses.includes(status) || retryableStatuses.some(s => message.includes(s))) return true;
  
  // Handle keywords in message
  if (
    message.includes('503') || 
    message.includes('429') ||
    message.includes('high demand') || 
    message.includes('temporary') ||
    message.includes('try again later') ||
    message.includes('Service Unavailable') ||
    message.includes('Quota exceeded') ||
    message.includes('Failed to generate audio') || // Allow retrying on empty audio generation
    message.includes('OTHER finish reason') // Explicitly retry on technical/unknown finish reasons
  ) return true;
  
  return false;
};

// Execute with retry logic
const executeWithRetry = async <T>(
  fn: () => Promise<T>,
  retries: number = MAX_RETRIES
): Promise<T> => {
  let lastError: any;
  
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (error: any) {
      lastError = error;
      
      // If it's not a retryable error or we've exhausted retries, throw immediately
      if (!isRetryableError(error) || attempt === retries) {
        if (attempt === retries) {
          console.error(`Gemini API: Maximum retries (${retries}) reached. Failing.`, error);
        } else {
          console.error("Gemini API: Non-retryable error encountered.", error);
        }
        throw error;
      }
      
      // Calculate delay with exponential backoff + jitter
      // 1000ms * 2^attempt, plus up to 1000ms of random jitter
      const expDelay = INITIAL_DELAY_MS * Math.pow(2, attempt);
      const jitter = Math.random() * INITIAL_DELAY_MS;
      const delay = expDelay + jitter;
      
      console.warn(`Gemini API: Busy (attempt ${attempt + 1}/${retries + 1}). Retrying in ${Math.round(delay)}ms...`);
      
      // Wait before retrying
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
  
  throw lastError;
};

const getAI = () => new GoogleGenAI({ apiKey: import.meta.env.VITE_GEMINI_API_KEY! });

// Available Gemini voices
export const VOICES: Voice[] = [
  // American male voices
  { id: 'am-male-1', name: 'American Male 1', accent: 'American', gender: 'male', voiceName: 'charon' },
  { id: 'am-male-2', name: 'American Male 2', accent: 'American', gender: 'male', voiceName: 'fenrir' },
  { id: 'am-male-3', name: 'American Male 3', accent: 'American', gender: 'male', voiceName: 'puck' },
  
  // American female voices
  { id: 'am-female-1', name: 'American Female 1', accent: 'American', gender: 'female', voiceName: 'kore' },
  { id: 'am-female-2', name: 'American Female 2', accent: 'American', gender: 'female', voiceName: 'aoede' },
  { id: 'am-female-3', name: 'American Female 3', accent: 'American', gender: 'female', voiceName: 'autonoe' },
  
  // British male voices
  { id: 'br-male-1', name: 'British Male 1', accent: 'British', gender: 'male', voiceName: 'orus' },
  { id: 'br-male-2', name: 'British Male 2', accent: 'British', gender: 'male', voiceName: 'umbriel' },
  { id: 'br-male-3', name: 'British Male 3', accent: 'British', gender: 'male', voiceName: 'puck' },
  
  // British female voices
  { id: 'br-female-1', name: 'British Female 1', accent: 'British', gender: 'female', voiceName: 'despina' },
  { id: 'br-female-2', name: 'British Female 2', accent: 'British', gender: 'female', voiceName: 'leda' },
  { id: 'br-female-3', name: 'British Female 3', accent: 'British', gender: 'female', voiceName: 'gacrux' },
];

export const geminiService = {
  async generatePhonetics(text: string, accent: Accent): Promise<{ ipa: string; simplePhonetic: string }> {
    return executeWithRetry(async () => {
      const ai = getAI();
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: `Generate the IPA (International Phonetic Alphabet) and a "Simple English" phonetic guide for the following text in a ${accent} accent. 
        The "Simple English" guide should be easy for a non-expert to read (e.g., "knife" -> "nife").
        IMPORTANT: Ensure the phonetics accurately reflect the specific nuances of the ${accent} accent (e.g., rhoticity in American vs non-rhoticity in British, different vowel sounds like /æ/ vs /ɑː/).
        Format the output as JSON with keys "ipa" and "simplePhonetic".
        Text: "${text}"`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              ipa: { type: Type.STRING },
              simplePhonetic: { type: Type.STRING }
            },
            required: ["ipa", "simplePhonetic"]
          }
        }
      });

      if (!response.text) {
        throw new Error("No text content in response");
      }
      return JSON.parse(response.text);
    });
  },

  async speak(text: string, accent: Accent, voiceId?: string): Promise<string> {
    return executeWithRetry(async () => {
      const ai = getAI();
      
      // Get voice mapping, default to first voice of the accent if not specified
      let voiceName = accent === 'American' ? 'charon' : 'orus';
      
      if (voiceId) {
        const voice = VOICES.find(v => v.id === voiceId);
        if (voice) {
          voiceName = voice.voiceName;
        }
      }
      
      try {
        const response = await ai.models.generateContent({
          model: "gemini-2.5-flash-preview-tts",
          contents: [{ parts: [{ text: `Speak this in a natural ${accent} accent: ${text}` }] }],
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
          },
        });

        const candidate = response.candidates?.[0];
        const base64Audio = candidate?.content?.parts?.[0]?.inlineData?.data;
        
        if (!base64Audio) {
          // Log details for debugging missing audio
          const reason = candidate?.finishReason || 'UNKNOWN';
          console.warn(`Gemini TTS: Missing audio data in response. Reason: ${reason}`, {
            finishReason: reason,
            safetyRatings: candidate?.safetyRatings,
            citationMetadata: candidate?.citationMetadata
          });
          
          if (reason === 'SAFETY') {
            throw new Error("Audio generation blocked by safety filters. Please try different text.");
          }
          
          // For OTHER reason, we provide a more specific error that helps the retry logic
          if (reason === 'OTHER') {
            throw new Error(`Failed to generate audio (OTHER finish reason) - retrying...`);
          }
          
          throw new Error("Failed to generate audio - empty response");
        }
        
        return base64Audio;
      } catch (error: any) {
        // If it's already one of our handled errors, rethrow
        if (
          error.message.includes("safety filters") || 
          error.message.includes("Failed to generate audio") ||
          error.message.includes("OTHER finish reason")
        ) {
          throw error;
        }
        
        console.error("Gemini TTS API call failed:", error);
        throw error;
      }
    });
  },

  async evaluatePronunciation(
    originalText: string, 
    audioBase64: string, 
    accent: Accent
  ): Promise<EvaluationResult> {
    return executeWithRetry(async () => {
      const ai = getAI();
      const response = await ai.models.generateContent({
        model: "gemini-3.1-pro-preview",
        contents: {
          parts: [
            { text: `Evaluate the English pronunciation of the provided audio against this text: "${originalText}". 
            The target accent is ${accent}. 
            Provide scores (0-100) for overall, accent, pronunciation, fluency, and intonation.
            Identify mispronounced words and provide their correct IPA, what the user likely said in IPA, and a suggestion for improvement.
            Also provide a general feedback summary in Markdown.` },
            { inlineData: { data: audioBase64, mimeType: "audio/webm" } }
          ]
        },
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              overallScore: { type: Type.NUMBER },
              accentScore: { type: Type.NUMBER },
              pronunciationScore: { type: Type.NUMBER },
              fluencyScore: { type: Type.NUMBER },
              intonationScore: { type: Type.NUMBER },
              feedback: { type: Type.STRING },
              mispronouncedWords: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    word: { type: Type.STRING },
                    correctIPA: { type: Type.STRING },
                    userIPA: { type: Type.STRING },
                    suggestion: { type: Type.STRING }
                  },
                  required: ["word", "correctIPA", "userIPA", "suggestion"]
                }
              }
            },
            required: ["overallScore", "accentScore", "pronunciationScore", "fluencyScore", "intonationScore", "feedback", "mispronouncedWords"]
          }
        }
      });

      if (!response.text) {
        throw new Error("No text content in response");
      }
      return JSON.parse(response.text);
    });
  }
};
