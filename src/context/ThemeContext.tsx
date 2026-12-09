// ============================================================================
// CISCO AUTOMATED v2.1 - GLOBAL THEME CONTEXT (CYBER HUD & ENTERPRISE)
// ============================================================================

import React, { createContext, useContext, useState, useEffect } from 'react';
import { AppTheme } from '../modules/dsv/types';

interface ThemeContextType {
  theme: AppTheme;
  toggleTheme: () => void;
  setTheme: (theme: AppTheme) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setTheme] = useState<AppTheme>(() => {
    try {
      return localStorage.getItem('cisco_app_theme') === 'enterprise' ? 'enterprise' : 'cyber';
    } catch {
      return 'cyber';
    }
  });

  const toggleTheme = () => {
    setTheme((prev) => prev === 'cyber' ? 'enterprise' : 'cyber');
  };

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      if (localStorage.getItem('cisco_app_theme') !== theme) {
        localStorage.setItem('cisco_app_theme', theme);
      }
    } catch {
      // The selected theme still applies for this session.
    }
  }, [theme]);

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useAppTheme = (): ThemeContextType => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useAppTheme debe utilizarse dentro de un ThemeProvider');
  }
  return context;
};
