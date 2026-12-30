/** @type {import('next').NextConfig} */
const nextConfig = {
    distDir: process.env.NODE_ENV === 'development' && process.env.GROUP_BUY_LOCAL_PREVIEW === '1' ? '.next-group-buy' : '.next',
    // Keep the admin preview separate from the user app’s localhost cookies.
    allowedDevOrigins: ['127.0.0.1'],
    // PDFKit loads its built-in AFM font metrics from disk at runtime. Keeping
    // it external prevents Next from relocating the package into vendor-chunks.
    serverExternalPackages: ['pdfkit'],
    // Include the dynamically-read font metrics in Vercel's serverless output.
    outputFileTracingIncludes: {
      '/**': ['./certificates/mysql-ca.crt'],
      '/api/intelligence/reports/[pidReport]/generate': [
        './node_modules/pdfkit/js/data/*.afm',
      ],
    },
    async redirects() {
      return [
        {
          source: '/dashboard/corporate-gifts',
          destination: '/dashboard/corporate-sourcing',
          permanent: true,
        },
      ];
    },
    reactStrictMode: true,
    images: {
        //domains: ['hebbkx1anhila5yf.public.blob.vercel-storage.com'],
        remotePatterns: [
          {
            protocol: 'https',
            hostname: 'res.cloudinary.com',
            port: '',
            pathname: '/**',
          },
        ],
    },
};

module.exports = nextConfig;
