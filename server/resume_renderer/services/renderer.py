import os
import shutil
import subprocess
import tarfile
import tempfile
from io import BytesIO

try:
    import docker
except Exception:
    docker = None


client = None
if docker is not None:
    try:
        client = docker.from_env()
    except Exception:
        client = None


def _get_docker_client():
    """Return a live Docker client, reconnecting if the module was imported too early."""
    global client

    if client is not None:
        return client

    if docker is None:
        return None

    try:
        client = docker.from_env()
    except Exception:
        client = None

    return client

LATEX_IMAGE_NAME = os.getenv("LATEX_IMAGE_NAME", "resume-renderer:latest")
DOCKERFILE_PATH = os.path.join(os.path.dirname(__file__), "..", "Dockerfile")


def ensure_image_exists(force_rebuild=False):
    """Build the LaTeX image if it is not already available locally."""
    current_client = _get_docker_client()
    if current_client is None:
        raise RuntimeError(
            "Docker client is not available. Install docker SDK and ensure Docker daemon is running."
        )

    if force_rebuild:
        print("Force rebuilding the LaTeX image...")
        try:
            current_client.images.remove(LATEX_IMAGE_NAME, force=True)
        except Exception:
            pass  # Image doesn't exist, no need to remove
    try:
        current_client.images.get(LATEX_IMAGE_NAME)
    except Exception:
        if not os.path.exists(DOCKERFILE_PATH):
            raise RuntimeError(f"Dockerfile not found at {DOCKERFILE_PATH}")

        dockerfile_dir = os.path.dirname(DOCKERFILE_PATH)
        current_client.images.build(
            path=dockerfile_dir,
            tag=LATEX_IMAGE_NAME,
            dockerfile="Dockerfile",
            rm=True,
        )


LATEX_CACHE_VOLUME = "latex-cache"
cache_volume = None
_cache_client = _get_docker_client()
if _cache_client is not None:
    try:
        cache_volume = _cache_client.volumes.get(LATEX_CACHE_VOLUME)
    except Exception:
        try:
            cache_volume = _cache_client.volumes.create(LATEX_CACHE_VOLUME)
        except Exception:
            cache_volume = None


CACHE_MARKER = "% renderer-v2"


def assemble_resume_latex(resume) -> str:
    """
    Assembles the full LaTeX document for a Resume instance.
    Uses the resume's visual_theme for the preamble and converter set.
    Updates resume.cached_latex and resume.latex_cache_valid.
    """
    # Stamped into every document this version assembles. Bumping it
    # invalidates every cached_latex written by an older renderer, which is
    # what makes a converter or preamble change take effect on resumes whose
    # content has not been touched since.
    if (
        resume.latex_cache_valid
        and resume.cached_latex
        and CACHE_MARKER in resume.cached_latex
    ):
        return resume.cached_latex

    from resume_renderer.schemas.converter_registry import get_converter

    converter_set_key = resume.visual_theme.converter_set_key
    config_override = resume.config_override or {}
    sections_latex = []

    for section in resume.sections.filter(is_visible=True).order_by("order").select_related("section_type"):
        stdef = section.section_type
        try:
            converter_fn = get_converter(converter_set_key, stdef.key)
        except KeyError:
            continue

        done_entries = section.entries.filter(generation_status="done").order_by("order")

        if stdef.allow_multiple_entries:
            # Each entry's content may be a single dict OR a list (LLM returns arrays).
            # Flatten so converters always receive a flat list of items.
            section_data = []
            for e in done_entries:
                if e.content is None:
                    continue
                if isinstance(e.content, list):
                    section_data.extend(e.content)
                else:
                    section_data.append(e.content)
        else:
            first = done_entries.first()
            section_data = first.content if first else None

        if not section_data:
            continue

        try:
            section_latex = converter_fn(section_data, config_override)
        except TypeError:
            section_latex = converter_fn(section_data)

        sections_latex.append(section_latex)

    preamble = resume.visual_theme.latex_preamble or ""
    if "__CONTENT__" not in preamble:
        # The data migration creates themes with an empty preamble and leaves
        # seed_templates to fill them in. Without this check the substitution
        # is a no-op and the user silently gets a blank PDF.
        raise RuntimeError(
            f"Visual theme '{resume.visual_theme.key}' has no usable LaTeX preamble "
            "(no __CONTENT__ placeholder). Run: python manage.py seed_templates"
        )

    full_latex = f"{CACHE_MARKER}\n" + preamble.replace(
        "__CONTENT__", "\n".join(sections_latex)
    )

    resume.cached_latex = full_latex
    resume.latex_cache_valid = True
    resume.save(update_fields=["cached_latex", "latex_cache_valid"])
    return full_latex


LATEX_CONTAINER_NAME = os.getenv("LATEX_CONTAINER_NAME", "latex-renderer")


def _get_latex_container():
    """Find the named running LaTeX container. Raises clearly if it isn't up."""
    current_client = _get_docker_client()
    if current_client is None:
        raise RuntimeError(
            "Docker client is not available. Start Docker Desktop and try again."
        )

    try:
        container = current_client.containers.get(LATEX_CONTAINER_NAME)
        if container.status == "running":
            return container
        raise RuntimeError(
            f"Container '{LATEX_CONTAINER_NAME}' exists but is not running "
            f"(status: {container.status}). Start it with:\n"
            f"  docker start {LATEX_CONTAINER_NAME}"
        )
    except docker.errors.NotFound:
        raise RuntimeError(
            f"Container '{LATEX_CONTAINER_NAME}' not found. Start it with:\n"
            f"  docker run -d --name {LATEX_CONTAINER_NAME} "
            f"--memory=1.5g -v {LATEX_CACHE_VOLUME}:/root/.cache/texmf "
            f"{LATEX_IMAGE_NAME} sleep infinity"
        )


LOGO_FILENAMES = ("iitb-logo.png", "iitb-logo.jpeg")


def _logo_dir() -> str:
    """Directory holding the logo files the templates \includegraphics."""
    return os.path.dirname(os.path.dirname(__file__))


def _local_pdflatex() -> str | None:
    """Path to a pdflatex on PATH, or None. Used only as a Docker fallback."""
    return shutil.which("pdflatex")


def compile_latex_locally(latex: str) -> bytes:
    """Compile with a pdflatex installed on the host.

    The Dockerised TeX Live is the supported path — it pins the exact package
    set — but requiring Docker just to preview a resume is a heavy ask for a
    contributor who already has TeX installed, so fall back to it.
    """
    pdflatex = _local_pdflatex()
    if pdflatex is None:
        raise RuntimeError("pdflatex is not installed on this machine.")

    with tempfile.TemporaryDirectory() as workdir:
        tex_path = os.path.join(workdir, "main.tex")
        with open(tex_path, "w", encoding="utf-8") as handle:
            handle.write(latex)

        for filename in LOGO_FILENAMES:
            source = os.path.join(_logo_dir(), filename)
            if os.path.exists(source):
                shutil.copyfile(source, os.path.join(workdir, filename))

        result = subprocess.run(
            [pdflatex, "-interaction=nonstopmode", "-halt-on-error", "main.tex"],
            cwd=workdir,
            capture_output=True,
            timeout=120,
        )

        pdf_path = os.path.join(workdir, "main.pdf")
        if not os.path.exists(pdf_path):
            logs = result.stdout.decode("utf-8", errors="replace")
            raise RuntimeError(
                f"Local pdflatex failed with exit code {result.returncode}: {logs[-4000:]}"
            )

        with open(pdf_path, "rb") as handle:
            return handle.read()


def compile_latex(latex: str) -> bytes:
    """Compile LaTeX into PDF bytes.

    Prefers the persistent Dockerised TeX Live container; falls back to a
    pdflatex on PATH when Docker is unavailable.
    """
    if _get_docker_client() is None:
        if _local_pdflatex():
            return compile_latex_locally(latex)
        raise RuntimeError(
            "No LaTeX toolchain available. Either start Docker Desktop and run "
            f"the '{LATEX_CONTAINER_NAME}' container, or install a TeX "
            "distribution so that pdflatex is on PATH."
        )

    try:
        container = _get_latex_container()
    except RuntimeError:
        # Docker is up but the render container is not. A local pdflatex still
        # gets the user their PDF; if there is none, report the Docker problem,
        # which is the one with actionable setup instructions.
        if _local_pdflatex():
            return compile_latex_locally(latex)
        raise

    try:
        encoded = latex.encode("utf-8")

        tar_buffer = BytesIO()
        with tarfile.open(fileobj=tar_buffer, mode="w") as tar:
            info = tarfile.TarInfo(name="main.tex")
            info.size = len(encoded)
            tar.addfile(tarinfo=info, fileobj=BytesIO(encoded))

            # Include logo files inside the container working directory if they exist
            base_dir = _logo_dir()
            for filename in LOGO_FILENAMES:
                logo_path = os.path.join(base_dir, filename)
                if os.path.exists(logo_path):
                    with open(logo_path, "rb") as f:
                        logo_data = f.read()
                    logo_info = tarfile.TarInfo(name=filename)
                    logo_info.size = len(logo_data)
                    tar.addfile(tarinfo=logo_info, fileobj=BytesIO(logo_data))

        tar_buffer.seek(0)
        container.put_archive("/usr/src/tex", tar_buffer.read())

        exit_code, out = container.exec_run(
            cmd="pdflatex -interaction=nonstopmode -output-directory=/usr/src/tex main.tex",
            workdir="/usr/src/tex",
        )
        if exit_code != 0:
            logs = out.decode("utf-8", errors="replace")
            raise RuntimeError(f"Compilation failed with exit code {exit_code}: {logs}")

        bits, _ = container.get_archive("/usr/src/tex/main.pdf")

        pdf_tar = BytesIO()
        for chunk in bits:
            pdf_tar.write(chunk)
        pdf_tar.seek(0)

        with tarfile.open(fileobj=pdf_tar, mode="r") as tar:
            pdf_file = tar.extractfile("main.pdf")
            if pdf_file is None:
                raise RuntimeError("PDF file not found in the container.")
            return pdf_file.read()
    except RuntimeError:
        # If compilation failed, the container is still healthy — keep it.
        raise
    except Exception as e:
        raise RuntimeError(f"Unexpected docker error: {e}") from e
