import type { Quiz } from './logic.ts';

export const SAMPLE: Quiz = {
  id: 'beispiel',
  title: 'Aufwärmrunde',
  questions: [
    {
      type: 'choice',
      text: 'Wofür steht die Abkürzung LAN?',
      options: ['Local Area Network', 'Long Access Node', 'Linked Audio Network', 'Large Area Net'],
      answer: 0,
    },
    {
      type: 'choice',
      text: 'In welchem Jahr erschien Counter-Strike 2?',
      options: ['2020', '2021', '2023', '2025'],
      answer: 2,
    },
    {
      type: 'estimate',
      text: 'Wie viele Blöcke ist eine Minecraft-Welt seit 1.18 hoch, vom tiefsten bis zum höchsten Punkt?',
      answer: 384,
      unit: 'Blöcke',
    },
    {
      type: 'choice',
      text: 'Welche Taste öffnet in den meisten Shootern den Punktestand?',
      options: ['Shift', 'Tab', 'F1', 'Q'],
      answer: 1,
    },
    { type: 'buzzer', text: 'Welches Tier ist das Maskottchen von Linux?', answer: 'Ein Pinguin (Tux)' },
    { type: 'estimate', text: 'Wie viele Tasten hat ein normales Klavier?', answer: 88, unit: 'Tasten' },
  ],
};
