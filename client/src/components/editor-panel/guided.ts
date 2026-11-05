// Scripted (non-AI) coaching for each section: an example to copy the shape
// of, and a few questions that turn into a good first draft.

export interface Guide {
    example: string
    questions: { label: string; hint: string }[]
}

const project: Guide = {
    example:
        'Campus Mess Review App, self project, Jan to Mar 2026. Built with React and Django. 400+ students rate daily menus. I designed the API and the weekly summary page.',
    questions: [
        {
            label: 'What is it called and what does it do?',
            hint: 'One sentence, as you would tell a friend.',
        },
        {
            label: 'What did you use to build it?',
            hint: 'Languages, libraries, tools, hardware.',
        },
        {
            label: 'What exactly did you do yourself?',
            hint: 'Your part, not the team’s. Design, code, testing, writing.',
        },
        {
            label: 'Any result or number? (skip if none)',
            hint: 'Users, speed, accuracy, rank. Only what is true.',
        },
        {
            label: 'When, and for whom? (course, guide, club, self)',
            hint: 'For example: Jan to Mar 2026, CS101, Prof. Rao.',
        },
    ],
}

export const GUIDES: Record<string, Guide> = {
    key_projects: project,
    other_projects: project,
    professional_experience: {
        example:
            'Software intern at Acme, Bengaluru, May to July 2025. Built a dashboard in React for the sales team. Cut report time from 2 hours to 10 minutes.',
        questions: [
            {
                label: 'Your role and company?',
                hint: 'For example: Software Intern at Acme.',
            },
            {
                label: 'When and where?',
                hint: 'May to July 2025, Bengaluru or remote.',
            },
            {
                label: 'What did you work on?',
                hint: 'The project or problem in one or two lines.',
            },
            {
                label: 'What did you do and with which tools?',
                hint: 'Your own contribution.',
            },
            {
                label: 'What changed because of it? (skip if unsure)',
                hint: 'A number or a clear outcome.',
            },
        ],
    },
    positions_of_responsibility: {
        example:
            'Web Team Member, DevCom, Aug 2025 to now. Maintain the club website. Organised a workshop for 120 students.',
        questions: [
            {
                label: 'Your role and which club or body?',
                hint: 'Council post, club role, TA, event head.',
            },
            { label: 'For how long?', hint: 'Aug 2025 to present.' },
            {
                label: 'What did you do, and how big was it?',
                hint: 'People led, events run, money handled.',
            },
        ],
    },
    scholastic_achievements: {
        example: 'Secured All India Rank 450 in JEE Advanced 2024.',
        questions: [
            {
                label: 'What did you achieve?',
                hint: 'Rank, scholarship, award, selection.',
            },
            {
                label: 'Which year, and out of how many? (optional)',
                hint: 'For example: 2024, out of 150,000 candidates.',
            },
        ],
    },
    technical_skills: {
        example: 'Languages: Python, C++, SQL. Tools: Git, Docker, Linux.',
        questions: [
            {
                label: 'Which programming languages do you know?',
                hint: 'Only ones you can actually use.',
            },
            {
                label: 'Which frameworks or libraries?',
                hint: 'React, Django, PyTorch, ...',
            },
            {
                label: 'Which tools or software?',
                hint: 'Git, Docker, SolidWorks, MATLAB, ...',
            },
        ],
    },
    courses: {
        example:
            'Computer Science: Data Structures and Algorithms, Operating Systems, Databases.',
        questions: [
            {
                label: 'Which subject area is this group for?',
                hint: 'Computer Science, Mathematics, Electronics.',
            },
            {
                label: 'Which courses did you take in it?',
                hint: 'Separate with commas.',
            },
        ],
    },
    education: {
        example: 'B.Tech., IIT Bombay, 2028 (Expected), CPI 8.9/10.',
        questions: [
            {
                label: 'Degree or exam, and where?',
                hint: 'B.Tech. at IIT Bombay, or Class XII at your school.',
            },
            {
                label: 'Year, and your marks?',
                hint: '2028 (Expected), 8.9/10.',
            },
        ],
    },
    header: {
        example:
            'Aarav Sharma, B.Tech., Computer Science, aarav@college.ac.in, +91 98765 43210.',
        questions: [
            {
                label: 'Your full name?',
                hint: 'As you want recruiters to see it.',
            },
            {
                label: 'Degree, department and college?',
                hint: 'B.Tech., Computer Science, IIT Bombay.',
            },
            {
                label: 'Email and phone?',
                hint: 'Use a college or professional email.',
            },
        ],
    },
}

export const guideFor = (sectionKey: string | undefined): Guide | undefined =>
    sectionKey ? GUIDES[sectionKey] : undefined

/** Joins answers into the text that goes in the entry's description box. */
export function composeAnswers(guide: Guide, answers: string[]): string {
    return guide.questions
        .map((q, i) => ({ q: q.label, a: (answers[i] ?? '').trim() }))
        .filter((x) => x.a)
        .map(
            (x) => `${x.q.replace(/\?$/, '').replace(/\s*\(.*\)$/, '')}: ${x.a}`
        )
        .join('\n')
}
