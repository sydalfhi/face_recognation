import { create } from "zustand";

export const useApp = create((set) => ({
  isUpload: 0,
  setIsUpload: (value = 0) => set({ isUpload: value }),
}));
