"""Bearer-token authentication against the REACH SSO service.

Orbit does not own its user accounts. Every protected view is wrapped in
``token_required``, which forwards the caller's bearer token to REACH's verify
endpoint and mirrors the returned identity into a local ``User`` row.
"""

import os
from functools import wraps

import requests
from django.conf import settings
from django.contrib.auth import get_user_model
from django.http import JsonResponse

REACH_VERIFY = os.getenv(
    "REACH_VERIFY_URL", "http://127.0.0.1:8000/api/sso/accounts/verify/"
)

DEV_TOKEN_PREFIX = "dev:"


def _dev_bypass_enabled() -> bool:
    """Local-only shortcut, double-gated on DEBUG so it cannot ship enabled."""
    return bool(getattr(settings, "DEBUG", False)) and bool(
        getattr(settings, "DEV_AUTH_BYPASS", False)
    )


def token_required(view_func):
    @wraps(view_func)
    def _wrapped(*args, **kwargs):
        if not args:
            return JsonResponse({"error": "Invalid request"}, status=500)

        # Support function-based views and class-based view methods.
        if hasattr(args[0], "META"):
            request = args[0]
        else:
            if len(args) < 2:
                return JsonResponse({"error": "Invalid request"}, status=500)
            request = args[1]
        bound_args = args

        if hasattr(request, "user") and request.user and request.user.is_authenticated:
            return view_func(*bound_args, **kwargs)

        auth_header = request.headers.get("Authorization") or request.META.get(
            "HTTP_AUTHORIZATION"
        )
        if not auth_header or not auth_header.startswith("Bearer "):
            return JsonResponse(
                {"error": "Authorization header missing or invalid"}, status=401
            )

        token = auth_header.split(" ", 1)[1].strip()
        if not token:
            return JsonResponse({"error": "Empty bearer token"}, status=401)

        User = get_user_model()

        # "Bearer dev:<username>" signs in as that user without contacting
        # REACH. Only honoured when DEBUG and DEV_AUTH_BYPASS are both on.
        if token.startswith(DEV_TOKEN_PREFIX) and _dev_bypass_enabled():
            username = token[len(DEV_TOKEN_PREFIX) :].strip() or "devuser"
            user, _ = User.objects.get_or_create(username=username)
            request.user = user
            return view_func(*bound_args, **kwargs)

        try:
            resp = requests.get(
                REACH_VERIFY,
                headers={
                    "Authorization": f"Bearer {token}",
                    "X-Service-Key": settings.RB_SERVICE_KEY,
                },
                timeout=5,
            )
        except Exception:
            return JsonResponse({"error": "Failed to reach REACH"}, status=502)

        if resp.status_code != 200:
            try:
                body = resp.json()
            except Exception:
                return JsonResponse({"error": "Invalid token"}, status=401)
            # REACH answers a bad or expired token with 403; the client only
            # refreshes its token on 401. A wrong service key stays a 403.
            if resp.status_code in (401, 403) and body.get("error") != "Invalid service key":
                return JsonResponse({"error": "Invalid or expired token", "detail": body.get("detail")}, status=401)
            return JsonResponse(body, status=resp.status_code)

        data = resp.json()
        username = data.get("user")
        if not username:
            return JsonResponse({"error": "Invalid response from REACH"}, status=500)

        user, _ = User.objects.get_or_create(username=username)

        # Keep the local mirror in step with REACH so the header converter can
        # fall back to the real name and email.
        profile = data.get("profile") or {}
        changed = []
        for field, key in (
            ("email", "email"),
            ("first_name", "first_name"),
            ("last_name", "last_name"),
        ):
            value = profile.get(key) or ""
            if value and getattr(user, field) != value:
                setattr(user, field, value)
                changed.append(field)
        if changed:
            user.save(update_fields=changed)

        request.user = user
        request.reach_student_profile = (
            data.get("profile") if data.get("role") == "student" else None
        )
        return view_func(*bound_args, **kwargs)

    return _wrapped
