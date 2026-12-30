FROM python:3.11-slim

# Fonts for any script; libfribidi0 orders right-to-left text
RUN apt-get update \
    && apt-get install -y --no-install-recommends fonts-dejavu-core fonts-noto-core fonts-noto-cjk fonts-symbola libfribidi0 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY ./text_overlay .

COPY ./utils ./utils
RUN pip install --no-cache-dir -r ./utils/requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

CMD [ "python", "-u", "text_overlay.py" ]
