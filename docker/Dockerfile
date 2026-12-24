FROM node:22-slim

RUN apt-get update -qq \
    && apt-get install -y -qq --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g cline \
    && npm cache clean --force

RUN mkdir -p /opt/bbchat-cline
WORKDIR /opt/bbchat-cline

COPY package.json ./
COPY bin ./bin
COPY src ./src
COPY skills ./skills
COPY docker/boot-with-bbchat.sh /usr/local/bin/boot-with-bbchat.sh

RUN chmod +x /opt/bbchat-cline/bin/bbchat-cline.mjs /usr/local/bin/boot-with-bbchat.sh \
    && ln -sf /opt/bbchat-cline/bin/bbchat-cline.mjs /usr/local/bin/bbchat-cline

ENV CLINE_TRUST_WORKSPACE=1

ENTRYPOINT ["/usr/local/bin/boot-with-bbchat.sh"]
