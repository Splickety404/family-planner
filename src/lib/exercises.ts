// The exercises the app can draw. Each is a start and an end pose; src/ui/Figure.tsx works out the knees and elbows.
// Side views face right. The floor is at 130. `lean` is the back's angle: 0 upright, 90 flat and facing down, -90 on the back.
type At = [x: number, y: number]
export type Pose = { hip: At; lean?: number; hands: At[]; feet: At[] }
export type Prop = 'bar' | 'bells' | 'bell'
export type Exercise = {
  name: string; also?: string[]; tip: string
  /** How its weight is counted. Without it, it's done with body weight. */ load?: 'lb each' | 'lb with bar' | 'lb'
  a: Pose; b: Pose; front?: boolean; holds?: Prop; /** Left edge, width and top of a bench. */ bench?: [number, number, number]
  /** Which way joints bend: 1 or -1, for each limb. */ elbow?: number[]; knee?: number[]
  /** A rack's upright: where it stands and how high its hook is. */ rack?: [number, number]
  /** On a treadmill, raised this much at the front. */ mill?: number
  /** Hardly moves. */ hold?: boolean
}
const stand: Pose = { hip: [96, 80.5], hands: [[100, 80]], feet: [[96, 130]] }

export const EXERCISES: Exercise[] = [
  { name: 'Barbell back squat', also: ['squat', 'back squat', 'barbell squat'], tip: 'Set the safety bars just below your lowest point. Bar on your upper back, chest up. Sit down between your heels, then drive up.', load: 'lb with bar', holds: 'bar', rack: [136, 44], elbow: [-1],
    a: { hip: [92, 80.5], lean: 3, hands: [[88, 45]], feet: [[92, 130]] }, b: { hip: [72, 110], lean: 34, hands: [[87, 79]], feet: [[92, 130]] } },
  { name: 'Barbell bench press', also: ['bench press'], tip: 'Use the safety bars or a spotter. Feet flat, shoulder blades squeezed. Lower to mid-chest, then press up over your shoulders.', load: 'lb with bar', holds: 'bar', rack: [28, 52], bench: [34, 74, 94], elbow: [1],
    a: { hip: [96, 87], lean: -90, hands: [[67, 69]], feet: [[116, 130]] }, b: { hip: [96, 87], lean: -90, hands: [[59, 51]], feet: [[116, 130]] } },
  { name: 'Goblet squat', tip: 'Hold one dumbbell upright at your chest. Sit down between your heels, chest tall, then push the floor away.', load: 'lb', holds: 'bell',
    a: { hip: [90, 80.5], lean: 3, hands: [[108, 56]], feet: [[92, 130]] }, b: { hip: [72, 110], lean: 32, hands: [[109, 90]], feet: [[92, 130]] } },
  { name: 'Dumbbell bench press', tip: 'Feet flat, shoulder blades squeezed together. Lower to the sides of your chest, then press up.', load: 'lb each', holds: 'bells', bench: [34, 74, 94], elbow: [1],
    a: { hip: [96, 87], lean: -90, hands: [[66, 72]], feet: [[116, 130]] }, b: { hip: [96, 87], lean: -90, hands: [[59, 51]], feet: [[116, 130]] } },
  { name: 'Barbell row', also: ['bent over row'], tip: 'Hinge forward with a flat back. Pull the bar to your belly button, elbows back, then lower slowly.', load: 'lb with bar', holds: 'bar',
    a: { hip: [76, 88], lean: 62, hands: [[108, 106]], feet: [[86, 130]] }, b: { hip: [76, 88], lean: 62, hands: [[98, 88]], feet: [[86, 130]] } },
  { name: 'Lateral raise', tip: 'Slight bend in the elbows. Lift out to shoulder height, no higher, and lower slowly. Go light.', load: 'lb each', holds: 'bells', front: true, elbow: [1, -1],
    a: { hip: [100, 80.5], hands: [[85, 79], [115, 79]], feet: [[92, 130], [108, 130]] }, b: { hip: [100, 80.5], hands: [[55, 46], [145, 46]], feet: [[92, 130], [108, 130]] } },
  { name: 'Overhead triceps extension', also: ['triceps extension'], tip: 'Hold one dumbbell with both hands. Keep your elbows by your ears and bend only at the elbow.', load: 'lb', holds: 'bell', elbow: [-1],
    a: { hip: [98, 80.5], hands: [[84, 30]], feet: [[98, 130]] }, b: { hip: [98, 80.5], hands: [[101, 8]], feet: [[98, 130]] } },
  { name: 'Deadlift', also: ['barbell deadlift'], tip: 'Bar over the middle of your feet. Flat back, arms straight. Push the floor away and stand tall; lower the same way.', load: 'lb with bar', holds: 'bar',
    a: { hip: [74, 100], lean: 52, hands: [[104, 113]], feet: [[94, 130]] }, b: stand },
  { name: 'Dumbbell shoulder press', also: ['shoulder press', 'overhead press'], tip: 'Start at your shoulders and press overhead. Squeeze your glutes so your lower back doesn’t arch.', load: 'lb each', holds: 'bells', front: true, elbow: [1, -1],
    a: { hip: [100, 80.5], hands: [[78, 38], [122, 38]], feet: [[92, 130], [108, 130]] }, b: { hip: [100, 80.5], hands: [[88, 9], [112, 9]], feet: [[92, 130], [108, 130]] } },
  { name: 'Reverse lunge', also: ['lunge'], tip: 'Step back and lower until both knees are bent. Push through the front heel to stand. Switch legs each time.', load: 'lb each', holds: 'bells',
    a: { hip: [100, 80.5], hands: [[102, 80]], feet: [[104, 130], [98, 130]] }, b: { hip: [92, 104], lean: 6, hands: [[97, 101]], feet: [[113, 130], [60, 126]] } },
  { name: 'One-arm dumbbell row', also: ['dumbbell row', 'one arm row'], tip: 'One hand on the bench, back flat. Pull the dumbbell to your hip, then lower. Finish one side, then switch.', load: 'lb', holds: 'bell', bench: [116, 62, 104],
    a: { hip: [78, 88], lean: 72, hands: [[108, 111], [132, 104]], feet: [[86, 130], [68, 130]] }, b: { hip: [78, 88], lean: 72, hands: [[94, 84], [132, 104]], feet: [[86, 130], [68, 130]] } },
  { name: 'Hammer curl', also: ['dumbbell curl', 'biceps curl', 'curl'], tip: 'Palms facing each other, elbows pinned to your sides. Curl up without swinging.', load: 'lb each', holds: 'bells',
    a: { hip: [98, 80.5], hands: [[101, 80]], feet: [[98, 130]] }, b: { hip: [98, 80.5], hands: [[114, 52]], feet: [[98, 130]] } },
  { name: 'Barbell curl', tip: 'Elbows pinned to your sides. Curl the bar to your chest without leaning back.', load: 'lb with bar', holds: 'bar',
    a: { hip: [96, 80.5], hands: [[103, 79]], feet: [[96, 130]] }, b: { hip: [96, 80.5], hands: [[115, 54]], feet: [[96, 130]] } },
  { name: 'Barbell hip thrust', also: ['hip thrust'], tip: 'Upper back on the bench, padded bar across your hips. Drive through your heels until your body is flat, and squeeze.', load: 'lb with bar', holds: 'bar', bench: [22, 42, 92],
    a: { hip: [93, 114], lean: -52, hands: [[93, 103]], feet: [[126, 130]] }, b: { hip: [99, 90], lean: -84, hands: [[97, 80]], feet: [[126, 130]] } },
  { name: 'Push-up', also: ['press up'], tip: 'Body in one straight line. Lower your chest near the floor and press up. Too hard? Put your hands on the bench.', elbow: [1], knee: [-1],
    a: { hip: [84, 109], lean: 67, hands: [[120, 130]], feet: [[38, 128]] }, b: { hip: [87, 120], lean: 80, hands: [[120, 130]], feet: [[38, 128]] } },
  { name: 'Romanian deadlift', also: ['rdl'], tip: 'Knees soft. Push your hips back and slide the bar down your thighs until your hamstrings stretch, then stand.', load: 'lb with bar', holds: 'bar',
    a: stand, b: { hip: [78, 86], lean: 64, hands: [[106, 104]], feet: [[92, 130]] } },
  { name: 'Step-up', tip: 'Whole foot on the bench. Push through that heel to stand, then step down with control. Switch legs each time.', load: 'lb each', holds: 'bells', bench: [112, 52, 106],
    a: { hip: [94, 84], lean: 8, hands: [[101, 82]], feet: [[126, 106], [90, 130]] }, b: { hip: [124, 58], hands: [[126, 56]], feet: [[126, 106], [134, 106]] } },
  { name: 'Bodyweight squat', also: ['air squat'], tip: 'Feet shoulder width. Sit back and down, arms out for balance, then stand tall.',
    a: { hip: [90, 80.5], lean: 3, hands: [[100, 80]], feet: [[92, 130]] }, b: { hip: [72, 110], lean: 34, hands: [[130, 76]], feet: [[92, 130]] } },
  { name: 'Walk', also: ['brisk walk', 'easy walk', 'cool down walk', 'warm up walk'], tip: 'Easy enough to talk. On a treadmill, flat and about 3 mph.', mill: 0,
    a: { hip: [98, 83], lean: 2, hands: [[116, 72], [84, 76]], feet: [[116, 130], [80, 129]] }, b: { hip: [98, 83], lean: 2, hands: [[84, 76], [116, 72]], feet: [[80, 129], [116, 130]] } },
  { name: 'Run', also: ['jog'], tip: 'A pace you can hold for the whole interval, with light, quick steps. On a treadmill, try 5 to 6 mph to start.', mill: 0,
    a: { hip: [96, 80], lean: 12, hands: [[126, 54], [90, 66]], feet: [[122, 120], [64, 112]] }, b: { hip: [96, 80], lean: 12, hands: [[90, 66], [126, 54]], feet: [[64, 112], [122, 120]] } },
  { name: 'Incline walk', also: ['hill walk', 'climb'], tip: 'Raise the treadmill to about 6% at 3 mph. Stand tall and don’t hang on to the rails. Lower the incline if you can’t talk.', mill: 14,
    a: { hip: [98, 81], lean: 8, hands: [[118, 68], [88, 74]], feet: [[118, 125], [80, 130]] }, b: { hip: [98, 81], lean: 8, hands: [[88, 74], [118, 68]], feet: [[80, 130], [118, 125]] } },
  { name: 'March in place', also: ['march', 'warm up'], tip: 'Lift your knees and swing your arms. Loosen your shoulders as you go.',
    a: { hip: [98, 80.5], hands: [[88, 74], [116, 60]], feet: [[112, 108], [98, 130]] }, b: { hip: [98, 80.5], hands: [[116, 60], [88, 74]], feet: [[98, 130], [112, 108]] } },
  { name: 'High knees', tip: 'Fast feet, knees up to hip height. March instead if you need to.',
    a: { hip: [98, 80], hands: [[88, 70], [120, 52]], feet: [[116, 98], [96, 129]] }, b: { hip: [98, 80], hands: [[120, 52], [88, 70]], feet: [[96, 129], [116, 98]] } },
  { name: 'Jumping jacks', also: ['jumping jack'], tip: 'Land softly. Step side to side instead for less impact.', front: true, elbow: [1, -1], knee: [1, -1],
    a: { hip: [100, 80.5], hands: [[84, 78], [116, 78]], feet: [[95, 130], [105, 130]] }, b: { hip: [100, 80.5], hands: [[76, 12], [124, 12]], feet: [[72, 126], [128, 126]] } },
  { name: 'Mountain climbers', also: ['mountain climber'], tip: 'Hands under your shoulders, hips level. Drive one knee forward at a time.',
    a: { hip: [84, 108], lean: 67, hands: [[120, 130]], feet: [[38, 128], [94, 128]] }, b: { hip: [84, 108], lean: 67, hands: [[120, 130]], feet: [[94, 128], [38, 128]] } },
  { name: 'Plank', also: ['forearm plank'], tip: 'Elbows under your shoulders. Squeeze your belly and glutes, and keep breathing. Knees down if your back sags.', hold: true,
    a: { hip: [84, 117], lean: 76, hands: [[138, 129]], feet: [[36, 129]] }, b: { hip: [84, 115.5], lean: 78, hands: [[138, 129]], feet: [[36, 129]] } },
  { name: 'Side plank', tip: 'Elbow under your shoulder, hips high, body in one line. Bend your bottom knee to make it easier.', hold: true,
    a: { hip: [84, 115], lean: 72, hands: [[136, 129], [120, 68]], feet: [[36, 128]] }, b: { hip: [84, 113], lean: 74, hands: [[136, 129], [120, 66]], feet: [[36, 128]] } },
  { name: 'Dead bug', tip: 'Press your lower back into the floor. Reach one arm back and the opposite leg out, then switch.', knee: [-1, -1], elbow: [1, 1],
    a: { hip: [104, 123], lean: -90, hands: [[34, 112], [67, 87]], feet: [[130, 97], [153, 118]] }, b: { hip: [104, 123], lean: -90, hands: [[67, 87], [34, 112]], feet: [[153, 118], [130, 97]] } },
  { name: 'Sit-ups', also: ['situp', 'sit up', 'crunch'], tip: 'Feet flat, chin off your chest. Curl up slowly and lower slowly. Don’t pull on your neck.', elbow: [1],
    a: { hip: [96, 123], lean: -86, hands: [[76, 106]], feet: [[134, 130]] }, b: { hip: [96, 123], lean: 4, hands: [[122, 98]], feet: [[134, 130]] } },
  { name: 'Glute bridge', also: ['bridge'], tip: 'Lie on your back, feet flat. Lift your hips until you’re straight from shoulders to knees, and squeeze.', elbow: [1],
    a: { hip: [96, 123], lean: -90, hands: [[93, 129]], feet: [[124, 130]] }, b: { hip: [93, 106], lean: -114, hands: [[93, 129]], feet: [[124, 130]] } },
  { name: 'Bird dog', tip: 'On hands and knees, back flat. Reach one arm forward and the opposite leg back, pause, then switch.', knee: [-1, -1],
    a: { hip: [78, 104], lean: 74, hands: [[150, 84], [115, 130]], feet: [[54, 128], [31, 92]] }, b: { hip: [78, 104], lean: 74, hands: [[115, 130], [150, 84]], feet: [[31, 92], [54, 128]] } },
  { name: 'Stretch', also: ['cool down', 'cool down stretch', 'forward fold'], tip: 'Reach up tall, then fold forward with soft knees. Move slowly and breathe.',
    a: { hip: [96, 80.5], hands: [[102, 10]], feet: [[96, 130]] }, b: { hip: [88, 84], lean: 122, hands: [[108, 124]], feet: [[96, 130]] } },
  { name: 'Rest', also: ['breathe', 'recover'], tip: 'Shake it out and breathe.', hold: true, front: true, elbow: [1, -1],
    a: { hip: [100, 80.5], hands: [[85, 78], [115, 78]], feet: [[92, 130], [108, 130]] }, b: { hip: [100, 82], hands: [[83, 78], [117, 78]], feet: [[92, 130], [108, 130]] } },
]

const plain = (s: string) => s.toLowerCase().replace(/\b(left|right|each side|slow|easy|fast)\b/g, ' ').replace(/[^a-z]+/g, ' ').trim().split(' ').map((w) => w.replace(/(?<=..)s$/, '')).join(' ')
const byName = new Map(EXERCISES.flatMap((e) => [e.name, ...(e.also ?? [])].map((n) => [plain(n), e] as const)))
/** Finds a drawing for a name someone typed, or nothing. */
export const exercise = (name: string): Exercise | undefined => byName.get(plain(name))
