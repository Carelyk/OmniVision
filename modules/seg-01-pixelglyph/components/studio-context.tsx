"use client";

import * as React from "react";
import { useSyncExternalStore } from "react";
import { MESSAGES, type Messages } from "@/modules/seg-01-pixelglyph/lib/i18n";
import type { Accent, Locale } from "@/modules/seg-01-pixelglyph/lib/types";

const LOCALE_KEY = "pixelglyph-locale";
const ACCENT_KEY = "pixelglyph-accent";
const CHANGE_EVENT = "pixelglyph-preferences-change";

function readStoredLocale(): Locale {
  if (typeof window === "undefined") return "en";
  return window.localStorage.getItem(LOCALE_KEY) === "id" ? "id" : "en";
}

function readStoredAccent(): Accent {
  if (typeof window === "undefined") return "violet";
  const value = window.localStorage.getItem(ACCENT_KEY);
  return value === "amber" || value === "rose" || value === "violet" ? value : "violet";
}

function subscribe(callback: () => void) {
  window.addEventListener(CHANGE_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(CHANGE_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

export function useI18n(): {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: Messages;
} {
  const locale = useSyncExternalStore(subscribe, readStoredLocale, () => "en" as Locale);
  const setLocale = React.useCallback((next: Locale) => {
    window.localStorage.setItem(LOCALE_KEY, next);
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);
  React.useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  return { locale, setLocale, t: MESSAGES[locale] };
}

export function useAccent(): {
  accent: Accent;
  setAccent: (accent: Accent) => void;
} {
  const accent = useSyncExternalStore(subscribe, readStoredAccent, () => "violet" as Accent);
  const setAccent = React.useCallback((next: Accent) => {
    window.localStorage.setItem(ACCENT_KEY, next);
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);
  React.useEffect(() => {
    document.documentElement.dataset.accent = accent;
  }, [accent]);
  return { accent, setAccent };
}
