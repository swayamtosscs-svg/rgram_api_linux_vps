import { NextApiRequest, NextApiResponse } from 'next';
import connectDB from '../../../lib/database';
import User from '../../../lib/models/User';
import formidable from 'formidable';
import fs from 'fs';
import path from 'path';

export const config = {
  api: {
    bodyParser: false,
  },
};

// Helper function to ensure directory exists
function ensureDirectoryExists(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

// Helper function to generate unique filename
function generateUniqueFileName(originalName: string, userId: string): string {
  const timestamp = Date.now();
  const randomString = Math.random().toString(36).substr(2, 9);
  const extension = path.extname(originalName);
  const baseName = path.basename(originalName, extension);
  
  // Sanitize filename by removing spaces and special characters
  const sanitizedBaseName = baseName
    .replace(/\s+/g, '_') // Replace spaces with underscores
    .replace(/[^a-zA-Z0-9._-]/g, '') // Remove special characters except dots, underscores, and hyphens
    .substring(0, 50); // Limit length to 50 characters
  
  return `${userId}_${timestamp}_${randomString}_${sanitizedBaseName}${extension}`;
}

// Helper function to delete old DP files
function deleteOldDPFiles(userId: string): { deletedFiles: string[], deletedCount: number } {
  const dpDir = path.join(process.cwd(), 'public', 'assets', 'dp', userId);
  const deletedFiles = [];
  let deletedCount = 0;

  if (fs.existsSync(dpDir)) {
    const files = fs.readdirSync(dpDir);
    
    for (const file of files) {
      const filePath = path.join(dpDir, file);
      try {
        fs.unlinkSync(filePath);
        deletedFiles.push(file);
        deletedCount++;
      } catch (fileError) {
        console.error(`Error deleting old DP file ${file}:`, fileError);
      }
    }

    // Try to remove the empty directory
    try {
      if (fs.readdirSync(dpDir).length === 0) {
        fs.rmdirSync(dpDir);
      }
    } catch (dirError) {
      console.log('Could not remove directory:', dirError);
    }
  }

  return { deletedFiles, deletedCount };
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'PUT') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    await connectDB();

    // Parse form data
    const form = formidable({
      maxFileSize: 10 * 1024 * 1024, // 10MB limit
      filter: (part) => {
        return part.mimetype ? part.mimetype.includes('image') : false;
      },
    });

    const [fields, files] = await form.parse(req);
    
    // Check if image file is provided
    if (!files.image || !Array.isArray(files.image) || files.image.length === 0) {
      return res.status(400).json({ error: 'Image file is required' });
    }

    const imageFile = files.image[0];
    
    // Validate file type
    if (!imageFile.mimetype || !imageFile.mimetype.startsWith('image/')) {
      return res.status(400).json({ error: 'Only image files are allowed' });
    }

    // Get user ID from form or use a default
    const userId = fields.userId?.[0] || 'default_user';
    
    // Delete old DP files first
    const { deletedFiles: oldFiles, deletedCount: oldCount } = deleteOldDPFiles(userId);
    
    // Create directory structure: public/assets/dp/{userId}/
    const uploadDir = path.join(process.cwd(), 'public', 'assets', 'dp', userId);
    ensureDirectoryExists(uploadDir);

    // Generate unique filename for new DP
    const fileName = generateUniqueFileName(imageFile.originalFilename || 'dp', userId);
    const filePath = path.join(uploadDir, fileName);

    // Copy file from temporary location to final location
    fs.copyFileSync(imageFile.filepath, filePath);

    // Clean up temporary file
    fs.unlinkSync(imageFile.filepath);

    // Generate public URL
    const publicUrl = `/assets/dp/${userId}/${fileName}`;

    // Get file stats
    const stats = fs.statSync(filePath);

    // Update user's avatar in database if user exists
    let userUpdated = false;
    let userInfo = null;
    try {
      const user = await User.findById(userId);
      if (user) {
        user.avatar = publicUrl;
        await user.save();
        userUpdated = true;
        userInfo = {
          username: user.username,
          email: user.email,
          fullName: user.fullName
        };
        console.log(`✅ Updated avatar for user ${userId}: ${publicUrl}`);
      } else {
        console.log(`⚠️ User ${userId} not found in database`);
      }
    } catch (dbError) {
      console.error('❌ Could not update user avatar in database:', dbError);
      // Continue with response even if DB update fails
    }

    res.status(200).json({
      success: true,
      message: 'DP replaced successfully',
      data: {
        newProfilePicture: {
          avatar: publicUrl,
          fileName: fileName,
          filePath: filePath,
          width: 400, // Default width for DP
          height: 400, // Default height for DP
          format: path.extname(fileName).substring(1),
          size: stats.size,
          uploadedAt: new Date()
        },
        oldProfilePicture: {
          deletedFiles: oldFiles,
          deletedCount: oldCount,
          wasDeleted: oldCount > 0
        },
        userUpdated: userUpdated,
        userInfo: userInfo,
        userId: userId,
        replacedAt: new Date(),
        storageType: 'local'
      }
    });

  } catch (error) {
    console.error('DP replace error:', error);
    res.status(500).json({ 
      error: 'Failed to replace DP',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
}
