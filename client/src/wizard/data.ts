// Suggestion lists for autocomplete and chips. Suggestions only: students can
// always type anything else.

export const COLLEGES = [
    'IIT Bombay', 'IIT Delhi', 'IIT Madras', 'IIT Kanpur', 'IIT Kharagpur', 'IIT Roorkee', 'IIT Guwahati',
    'IIT Hyderabad', 'IIT BHU Varanasi', 'IIT Indore', 'IIT Gandhinagar', 'IIT Ropar', 'IIT Patna',
    'IIT Mandi', 'IIT Jodhpur', 'IIT Bhubaneswar', 'IIT Tirupati', 'IIT Dhanbad (ISM)', 'IIT Palakkad',
    'IIT Jammu', 'IIT Dharwad', 'IIT Bhilai', 'IIT Goa',
    'NIT Trichy', 'NIT Warangal', 'NIT Surathkal', 'NIT Calicut', 'NIT Rourkela', 'NIT Allahabad',
    'NIT Jaipur', 'NIT Durgapur', 'NIT Kurukshetra', 'NIT Nagpur', 'NIT Silchar', 'NIT Hamirpur',
    'IIIT Hyderabad', 'IIIT Delhi', 'IIIT Bangalore', 'IIIT Allahabad', 'IIIT Gwalior',
    'BITS Pilani', 'BITS Goa', 'BITS Hyderabad', 'DTU', 'NSUT', 'IISc Bangalore', 'IISER Pune',
    'VIT Vellore', 'SRM Institute of Science and Technology', 'Manipal Institute of Technology',
    'COEP Pune', 'VJTI Mumbai', 'Jadavpur University', 'Anna University', 'PEC Chandigarh',
]

export const DEGREES = [
    'B.Tech.', 'Dual Degree (B.Tech. + M.Tech.)', 'B.Tech. + M.Tech.', 'B.E.', 'B.Sc.', 'B.Des.',
    'M.Tech.', 'M.Sc.', 'M.Des.', 'MBA', 'Ph.D.',
]

export const DEPARTMENTS = [
    'Computer Science and Engineering', 'Electrical Engineering', 'Mechanical Engineering',
    'Civil Engineering', 'Chemical Engineering', 'Aerospace Engineering', 'Metallurgical Engineering and Materials Science',
    'Engineering Physics', 'Energy Science and Engineering', 'Mathematics and Computing',
    'Electronics and Communication Engineering', 'Information Technology', 'Biotechnology', 'Chemistry', 'Physics',
    'Mathematics', 'Economics', 'Industrial Design',
]

export const SKILL_SUGGESTIONS: Record<string, string[]> = {
    Languages: ['Python', 'C++', 'C', 'Java', 'JavaScript', 'TypeScript', 'SQL', 'MATLAB', 'R', 'Go', 'Rust', 'Verilog', 'Bash'],
    'Frameworks & Libraries': [
        'React', 'Node.js', 'Django', 'Flask', 'FastAPI', 'Express', 'Next.js', 'PyTorch', 'TensorFlow',
        'NumPy', 'Pandas', 'scikit-learn', 'OpenCV', 'Flutter', 'Spring Boot',
    ],
    Tools: ['Git', 'GitHub', 'Docker', 'Linux', 'VS Code', 'Postman', 'Figma', 'LaTeX', 'AutoCAD', 'SolidWorks', 'ANSYS', 'MySQL', 'MongoDB', 'PostgreSQL'],
}

export const COURSE_SUGGESTIONS: Record<string, string[]> = {
    'Computer Science': [
        'Data Structures and Algorithms', 'Operating Systems', 'Computer Networks', 'Database Management Systems',
        'Design and Analysis of Algorithms', 'Machine Learning', 'Computer Architecture', 'Discrete Mathematics',
        'Theory of Computation', 'Software Systems',
    ],
    Mathematics: ['Linear Algebra', 'Calculus', 'Probability and Statistics', 'Differential Equations', 'Numerical Analysis', 'Real Analysis'],
    Electrical: ['Signals and Systems', 'Digital Electronics', 'Analog Circuits', 'Control Systems', 'Microprocessors', 'Communication Systems'],
    Mechanical: ['Thermodynamics', 'Fluid Mechanics', 'Machine Design', 'Heat Transfer', 'Manufacturing Processes', 'Strength of Materials'],
    Management: ['Microeconomics', 'Macroeconomics', 'Financial Accounting', 'Operations Research', 'Marketing Management'],
}

export const PROJECT_EXAMPLE = {
    title: 'Campus Mess Review App',
    org: 'Self Project',
    timeline: 'Jan 2026 - Mar 2026',
    tech: 'React, Django, PostgreSQL',
    details:
        'Built a web app where 400+ students rate daily mess menus\nDesigned the REST API and the database for ratings and menus\nAdded a weekly summary page for the mess committee',
}
