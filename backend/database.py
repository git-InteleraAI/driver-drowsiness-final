import sys
from supabase import create_client, Client
from backend_config import settings

supabase: Client = None

if settings.SUPABASE_URL and settings.SUPABASE_KEY:
    try:
        supabase = create_client(settings.SUPABASE_URL, settings.SUPABASE_KEY)
        print("INFO: Supabase client successfully initialized.")
    except Exception as e:
        print(f"ERROR: Failed to initialize Supabase client: {e}", file=sys.stderr)
else:
    print("WARNING: Supabase client is disabled. Set credentials in 'backend/.env'.", file=sys.stderr)

def get_db() -> Client:
    """
    Dependency helper to retrieve the Supabase database client.
    """
    if supabase is None:
        raise RuntimeError("Supabase client is not initialized. Please verify your environment variables.")
    return supabase
