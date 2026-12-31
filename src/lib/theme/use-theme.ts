"use client";

import { useEffect, useSyncExternalStore } from "react";

import { themeKey, type Theme } from "./theme";

const eventName = "keepl-theme";

function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(eventName, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(eventName, callback);
  };
}

function read(): Theme {
  try {
    const value = localStorage.getItem(themeKey);
    return value === "light" || value === "dark" ? value : "system";
  } catch {
    return "system";
  }
}

export function useTheme() {
  const theme = useSyncExternalStore<Theme>(subscribe, read, () => "system");
  useEffect(() => {
    const device = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () =>
      document.documentElement.classList.toggle(
        "dark",
        theme === "dark" || (theme === "system" && device.matches),
      );
    apply();
    device.addEventListener("change", apply);
    return () => device.removeEventListener("change", apply);
  }, [theme]);

  function setTheme(next: Theme) {
    try {
      localStorage.setItem(themeKey, next);
    } catch {
      return;
    }
    window.dispatchEvent(new Event(eventName));
  }
  return { theme, setTheme };
}
