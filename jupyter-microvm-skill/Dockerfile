# App layer for a Lambda MicroVM image running JupyterLab.
#
# This FROM provides ONLY your application layers. The MicroVM kernel + OS come
# from the Lambda managed base image, passed as --base-image-arn at
# create-microvm-image time (NOT here).
#
# Do NOT build locally — zip this file, upload to S3, and Lambda runs it
# server-side and snapshots the running process.
FROM python:3.12-slim-bookworm

RUN pip install --no-cache-dir \
      jupyterlab \
      pandas numpy matplotlib

WORKDIR /work

# Lambda routes inbound traffic to port 8080 by default.
EXPOSE 8080

# Auth is handled by the platform (JWE / X-aws-proxy-auth), so Jupyter's own
# token/password are disabled. disable_check_xsrf is required for headless API
# access; --allow-root because the image runs as root.
CMD ["jupyter", "lab", \
     "--allow-root", \
     "--ip=0.0.0.0", \
     "--port=8080", \
     "--no-browser", \
     "--ServerApp.token=", \
     "--ServerApp.password=", \
     "--ServerApp.allow_origin=*", \
     "--ServerApp.allow_remote_access=True", \
     "--ServerApp.disable_check_xsrf=True"]
