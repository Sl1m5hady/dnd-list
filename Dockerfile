FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd --create-home --uid 10001 appuser && mkdir /data && chown appuser:appuser /data
COPY backend backend
COPY frontend frontend
USER appuser
ENV DND_DB_PATH=/data/characters.db
EXPOSE 8000
CMD ["uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8000"]
