import uvicorn
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend_config import settings
from routes import auth, sessions, passengers, trips, admin

app = FastAPI(
    title="Driver Drowsiness Detection API",
    description="Backend API serving driver registration, session logging, and telemetry ingestion via Supabase.",
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc"
)

# Enable CORS for cross-origin mobile and web client requests
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], # In production, restrict this to specific mobile schemas or web domains
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include endpoint routers
app.include_router(auth.router, prefix="/api")
app.include_router(sessions.router, prefix="/api")
app.include_router(passengers.router, prefix="/api")
app.include_router(trips.router, prefix="/api")
app.include_router(admin.router, prefix="/api")

@app.get("/", tags=["Health"])
def root_endpoint():
    """
    Service health check endpoint.
    """
    return {
        "status": "online",
        "service": "Driver Drowsiness Detection Backend",
        "documentation": "/docs",
        "database": "Supabase PostgreSQL"
    }

if __name__ == "__main__":
    # Start the server locally
    uvicorn.run(
        "main:app", 
        host=settings.HOST, 
        port=settings.PORT, 
        reload=True
    )
