FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 AI_DOCS_ENABLED=false \
    OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
WORKDIR /srv/ai
COPY requirements.txt requirements-training.txt ./
RUN python -m pip install --no-cache-dir -r requirements.txt && python -m pip check
COPY app/ app/
COPY training/ training/
COPY alembic/versions/ alembic/versions/
USER 10001:10001
EXPOSE 8010
CMD ["python", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8010", "--no-access-log"]
