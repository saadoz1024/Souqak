"use client";
import { createContext } from "react";

// A modal makes the header inert. Both language controls use the same action.
export const DashboardLanguage = createContext<() => void>(() => {});
