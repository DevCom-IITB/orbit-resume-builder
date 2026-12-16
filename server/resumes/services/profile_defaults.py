"""Map the verified ReaCH student profile to resume entry content."""

import re

IIT_BOMBAY = "Indian Institute of Technology Bombay"

DEGREE_LABELS = {
    "bacheloroftechnology": "B.Tech",
    "btech": "B.Tech",
    "masteroftechnology": "M.Tech",
    "mtech": "M.Tech",
    "fouryearbs": "BS",
    "4yearbs": "BS",
    "bachelorofscience": "BS",
    "bs": "BS",
    "masterofscience": "M.Sc.",
    "msc": "M.Sc.",
    "doctorofphilosophy": "Ph.D.",
    "phd": "Ph.D.",
    "dualdegree": "Dual Degree",
    "dualdegreedd": "Dual Degree",
    "dd": "Dual Degree",
}


def resume_profile_defaults(request):
    profile = getattr(request, "reach_student_profile", None)
    if not isinstance(profile, dict):
        return {}

    def field(key):
        value = profile.get(key)
        return str(value).strip() if isinstance(value, (str, int, float)) else ""

    degree = field("degree")
    degree_key = re.sub(r"[^a-z0-9]", "", degree.lower())
    header = {
        "name": field("name"),
        "roll_no": field("roll_no"),
        "department": field("department"),
        "degree": DEGREE_LABELS.get(degree_key, degree),
        "institution": IIT_BOMBAY,
        "email": field("email"),
    }
    return {
        "header": {key: value for key, value in header.items() if value},
        "education": [{
            "examination": "Graduation",
            "university": "IIT Bombay",
            "institute": "IIT Bombay",
            "year": field("graduation_year"),
            "cpi": field("cpi"),
        }],
    }
