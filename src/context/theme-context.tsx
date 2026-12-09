
"use client";

import { trackFeature } from "@/lib/usage";
import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';

export type Theme = 'light' | 'dark';

// Define a default background image URL
const DEFAULT_BACKGROUND_IMAGE = "https://server.wallpaperalchemy.com/storage/wallpapers/60/stunning-sunset-wallpaper-4k-high-resolution.jpg";


interface ThemeContextType {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  backgroundImage: string | null;
  setBackgroundImage: (url: string) => void;
  defaultBackgroundImage: string;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};

/** Old devices may still hold one of the removed themes: every dark one becomes "dark", the rest "light". */
const toTheme = (stored: string | null): Theme | null =>
  !stored ? null : stored === 'dark' || stored === 'dark-purple' || stored.endsWith('-dark') ? 'dark' : 'light';

export const ThemeProvider = ({ children }: { children: ReactNode }) => {
  const [theme, setTheme] = useState<Theme>('light');
  const [backgroundImage, setBackgroundImage] = useState<string | null>(null);
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
    
    // Theme setup
    const storedTheme = toTheme(localStorage.getItem('theme'));
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    
    if (storedTheme) {
      setTheme(storedTheme);
    } else {
      setTheme(prefersDark ? 'dark' : 'light');
    }

    // Background image setup
    const storedBackgroundImage = localStorage.getItem('backgroundImage');
    if (storedBackgroundImage) {
        setBackgroundImage(storedBackgroundImage);
    } else {
        setBackgroundImage(DEFAULT_BACKGROUND_IMAGE);
    }


  }, []);

  const handleSetTheme = (newTheme: Theme) => {
    setTheme(newTheme);
    trackFeature('theme.switch');
    localStorage.setItem('theme', newTheme);
  };
  
  const handleSetBackgroundImage = (url: string) => {
      setBackgroundImage(url);
      if (url) {
          localStorage.setItem('backgroundImage', url);
      } else {
          localStorage.removeItem('backgroundImage');
          setBackgroundImage(DEFAULT_BACKGROUND_IMAGE); // Fallback to default when URL is cleared
      }
  };

  useEffect(() => {
    if (isMounted) {
        document.documentElement.className = ''; // Clear all classes
        document.documentElement.classList.add(theme);
    }
  }, [theme, isMounted]);

  const contextValue = {
    theme,
    setTheme: handleSetTheme,
    backgroundImage,
    setBackgroundImage: handleSetBackgroundImage,
    defaultBackgroundImage: DEFAULT_BACKGROUND_IMAGE
  };
  
  if (!isMounted) {
      return null;
  }

  return (
    <ThemeContext.Provider value={contextValue}>
      {children}
    </ThemeContext.Provider>
  );
};
