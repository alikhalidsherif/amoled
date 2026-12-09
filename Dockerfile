FROM nginx:alpine

# Only the runtime payload goes into the image; see .dockerignore for the
# build-context exclusions (tests, docs, screenshots, node_modules, .git).
COPY index.html robots.txt sitemap.xml /usr/share/nginx/html/
COPY src /usr/share/nginx/html/src
COPY styles /usr/share/nginx/html/styles
COPY assets /usr/share/nginx/html/assets
COPY scenes /usr/share/nginx/html/scenes
COPY sim /usr/share/nginx/html/sim
COPY gen /usr/share/nginx/html/gen
COPY guide /usr/share/nginx/html/guide
COPY generator /usr/share/nginx/html/generator

COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
