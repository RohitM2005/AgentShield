# syntax=docker/dockerfile:1
FROM eclipse-temurin:21-jdk-jammy@sha256:7b175f5978be1490586b15feee7e1ae02bf683435ff0d5ecad2f0449938ea604 AS backend-build
WORKDIR /build
COPY backend/.mvn/ .mvn/
COPY --chmod=0755 backend/mvnw ./mvnw
COPY backend/pom.xml ./
COPY backend/src/main/ src/main/
RUN --mount=type=cache,target=/root/.m2 sed -i 's/\r$//' mvnw && ./mvnw -B -Dmaven.test.skip=true package

FROM eclipse-temurin:21-jre-jammy@sha256:9e5b452b9c76fa3d7bc9b641e628ac017c100159545afc1edaba3e4787480c05 AS java-runtime
FROM python:3.14-slim-bookworm@sha256:8113e7fe6bf6713f1db2c837e440008dee31fa8455f28f7cc9b087044436edba
ENV JAVA_HOME=/opt/java/openjdk \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1
ENV PATH="${JAVA_HOME}/bin:${PATH}"
RUN apt-get update \
    && apt-get install -y --no-install-recommends nginx ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system agentshield \
    && useradd --system --gid agentshield --no-create-home agentshield
COPY --from=java-runtime /opt/java/openjdk /opt/java/openjdk
COPY deploy/render/requirements-mcp-linux.txt /srv/agentshield/
RUN python -m pip install --no-cache-dir --only-binary=:all: --require-hashes \
    -r /srv/agentshield/requirements-mcp-linux.txt
COPY --from=backend-build /build/target/agentshield-backend-0.1.0-SNAPSHOT.jar /srv/agentshield/backend.jar
COPY agent/*.py /srv/agentshield/agent/
COPY deploy/render/entrypoint.py deploy/render/nginx.conf.template /srv/agentshield/
WORKDIR /srv/agentshield
USER agentshield
EXPOSE 10000
HEALTHCHECK --interval=20s --timeout=3s --start-period=120s --retries=3 \
    CMD ["python", "/srv/agentshield/entrypoint.py", "--healthcheck"]
ENTRYPOINT ["python", "/srv/agentshield/entrypoint.py"]
