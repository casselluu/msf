.PHONY: build server web install clean

VERSION ?= 1.0.0
PREFIX ?= /usr/local/msm
DATA_DIR ?= /opt/msm

build: server web

server:
	cd server && npm install && npm run build

web:
	cd web && npm install && npm run build

install: build
	./install.sh --prefix $(PREFIX) --data-dir $(DATA_DIR)

clean:
	rm -rf server/dist web/dist server/node_modules web/node_modules

.PHONY: dev-server dev-web
dev-server:
	cd server && npm run dev

dev-web:
	cd web && npm run dev
