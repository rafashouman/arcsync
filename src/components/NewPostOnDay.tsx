'use client';

import { Plus } from 'lucide-react';
import { useSchedulerStore } from '@/src/store/useSchedulerStore';

/** `day` is YYYY-MM-DD, so the date does not shift between server and browser time zones. */
export default function NewPostOnDay({ day, label }: { day: string; label: string }) {
  const openModal = useSchedulerStore((state) => state.openModal);
  return <button type="button" className="icon-button" aria-label={`Criar publicação para ${label}`} onClick={() => openModal(new Date(`${day}T12:00:00`))}><Plus size={18} strokeWidth={1.75} aria-hidden="true"/></button>;
}
