export const PATHS = {
  'home': 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  'person': 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  'clock': 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  'calendar': 'M5 6h14v14H5zM5 10h14M9 3v4M15 3v4',
  'tasks': 'M4 7l2 2 3-4M4 16l2 2 3-4M12 7h8M12 17h8',
  'budget': 'M4 7h15v12H4zM4 7l11-3v3M15 13h4',
  'edit': 'M4 20l1-5L16 4l4 4L9 19zM13 7l4 4',
  'more': 'M5 12h.01M12 12h.01M19 12h.01',
  'plus': 'M12 5v14M5 12h14',
  'check': 'M5 12l5 5 9-10',
  'left': 'M15 5l-7 7 7 7',
  'right': 'M9 5l7 7-7 7',
  'x': 'M6 6l12 12M18 6L6 18',
  'up': 'M12 19V5M6 11l6-6 6 6',
  'school': 'M3 9l9-4 9 4-9 4zM7 11v5c3 2 7 2 10 0v-5',
  'heart': 'M12 20s-8-5-8-11a4 4 0 018-2 4 4 0 018 2c0 6-8 11-8 11z',
  'briefcase': 'M4 8h16v11H4zM9 8V5h6v3M4 13h16',
  'gift': 'M5 10h14v10H5zM4 7h16v3H4zM12 7v13M12 7c-5 0-5-5-2-4l2 4 2-4c3-1 3 4-2 4',
  'ball': 'M12 4a8 8 0 100 16 8 8 0 000-16zM4 12h16M12 4c4 5 4 11 0 16M12 4c-4 5-4 11 0 16',
  'cake': 'M5 20v-8h14v8zM5 16c2 2 5 2 7 0 2 2 5 2 7 0M12 12V8M12 5v.01',
  'star': 'M12 3l2.6 6 6.4.6-4.800 4.300 1.400 6.300L12 17l-5.600 3.200 1.400-6.300L3 9.600 9.400 9z',
  'house': 'M4 11l8-7 8 7v9H4zM10 20v-5h4v5',
  'repeat': 'M5 11a7 7 0 0112-4l2 2M19 5v4h-4M19 13a7 7 0 01-12 4l-2-2M5 19v-4h4',
  'link': 'M10 14a4 4 0 006 0l3-3a4 4 0 00-6-6l-1 1M14 10a4 4 0 00-6 0l-3 3a4 4 0 006 6l1-1',
  'cat': 'M5 4l4 3h6l4-3v9a7 7 0 01-14 0zM9.500 12v.01M14.500 12v.01M11 15.500h2',
  'paw': 'M12 12c-3 0-5.500 3-5.500 5.500S9 20 12 19.500s5.500.500 5.500-2S15 12 12 12zM6.500 11a1.700 1.700 0 11-3.400 0 1.700 1.700 0 013.400 0zM10.900 6.500a1.700 1.700 0 11-3.400 0 1.700 1.700 0 013.400 0zM16.500 6.500a1.700 1.700 0 11-3.400 0 1.700 1.700 0 013.400 0zM20.900 11a1.700 1.700 0 11-3.400 0 1.700 1.700 0 013.400 0z',
  'fish': 'M3 12c4-6 10-6 14 0-4 6-10 6-14 0zM17 12l4-4v8zM7.500 11v.01',
  'car': 'M4 16v-4l2-5h12l2 5v4zM4 12h16M7 16v2M17 16v2',
  'food': 'M7 3v18M4 3v5a3 3 0 006 0V3M17 21V3c-3 1-4 5-4 9h4',
  'plane': 'M3 12l18-8-7 17-3-7zM11 14l10-10',
  'music': 'M9 18V5l10-2v13M9 18a2.500 2.500 0 11-5 0 2.500 2.500 0 015 0zM19 16a2.500 2.500 0 11-5 0 2.500 2.500 0 015 0z',
  'palette': 'M12 4a8 8 0 100 16c2 0 2-1.500 1.500-2.500S14 15 16 15h2c1.500 0 2-1.500 2-3 0-4.500-3.500-8-8-8zM8 12v.01M10 8v.01M15 8.500v.01'
} as const
export type IconName = keyof typeof PATHS

export const SYMBOLS: [IconName, string][] = [['house','House'],['school','School'],['heart','Heart'],['briefcase','Briefcase'],['gift','Gift'],['ball','Ball'],['cake','Cake'],['star','Star'],['cat','Cat'],['paw','Paw'],['fish','Fish'],['car','Car'],['food','Meal'],['plane','Trip'],['music','Music']]

export const Icon = ({ name }: { name: string }) => (
  <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name as IconName] ?? PATHS.star} /></svg>
)
