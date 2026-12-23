FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libxrender1 libxext6 libx11-6 libexpat1 \
    && rm -rf /var/lib/apt/lists/*
COPY requirements.txt /app/
RUN pip install --no-cache-dir -r /app/requirements.txt
COPY *.py /app/
RUN useradd --system cad && mkdir /data && chown cad /data
USER cad
WORKDIR /app
EXPOSE 8080
CMD ["python", "app.py", "--store", "/data"]
