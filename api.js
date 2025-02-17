const { google } = require('googleapis')

const authenticate = async () => {
    const credentials = JSON.parse(process.env.GOOGLE_CREDENTIALS);
        const auth = new google.auth.GoogleAuth({
            credentials,
            scopes: [process.env.GOOGLE_SHEET_SCOPES || "https://www.googleapis.com/auth/spreadsheets"],
        });

        const sheets = google.sheets({ version: "v4", auth });
    
    return sheets;
}

module.exports = { authenticate };