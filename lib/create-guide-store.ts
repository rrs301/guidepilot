import { create } from "zustand";

type CreateGuideState = {
  open: boolean;
  openForm: () => void;
  closeForm: () => void;
};

/** Whether the Create guide form is open. Every Create guide button opens the same form. */
export const useCreateGuideStore = create<CreateGuideState>()((set) => ({
  open: false,
  openForm: () => set({ open: true }),
  closeForm: () => set({ open: false }),
}));
