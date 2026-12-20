FROM python:3.12-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app/src

COPY pyproject.toml ./
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir "fastapi>=0.115,<1.0" "uvicorn[standard]>=0.32,<1.0" "pydantic>=2.9,<3.0" "pytest>=8.3,<9.0" "httpx>=0.27,<1.0"

COPY src ./src
COPY tests ./tests

CMD ["uvicorn", "vyavora_agent.main:app", "--host", "0.0.0.0", "--port", "8000"]
