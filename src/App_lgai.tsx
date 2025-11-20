import { useEffect, useRef, useState } from "react"
import * as faceapi from 'face-api.js';

function App() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isModelsLoaded, setIsModelsLoaded] = useState(false);
  const [isCameraStarted, setIsCameraStarted] = useState(false);
  const [attendanceStatus, setAttendanceStatus] = useState<string>("");
  const [employeeId, setEmployeeId] = useState<string>("");
  const [similarityPercent, setSimilarityPercent] = useState<number>(0);
  const [isLivenessCheck, setIsLivenessCheck] = useState(false);
  const [livenessStep, setLivenessStep] = useState<string>("");
  const [livenessProgress, setLivenessProgress] = useState<number>(0);

  // PERBAIKAN: Gunakan useState untuk registeredFaces
  const [registeredFaces, setRegisteredFaces] = useState<Map<string, Float32Array>>(new Map());

  // State untuk liveness detection
  const faceHistory = useRef<any[]>([]);
  const livenessCheckInterval = useRef<NodeJS.Timeout | null>(null);
  const livenessTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    loadModels();
    return () => {
      // Cleanup timeout
      if (livenessTimeoutRef.current) {
        clearTimeout(livenessTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (isModelsLoaded && isCameraStarted) {
      detectFaces();
    }
  }, [isModelsLoaded, isCameraStarted]);

  const loadModels = async () => {
    try {
      const MODEL_URL = '/models';
      await faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL);
      await faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL);
      await faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL);

      console.log('Models loaded successfully');
      setIsModelsLoaded(true);
    } catch (error) {
      console.error('Error loading models:', error);
    }
  }

  const startCamera = async () => {
    try {
      if (!videoRef.current) return;

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: 640,
          height: 480,
          facingMode: "user"
        }
      });

      videoRef.current.srcObject = stream;

      return new Promise<void>((resolve) => {
        if (videoRef.current) {
          videoRef.current.onloadedmetadata = () => {
            videoRef.current?.play();
            setIsCameraStarted(true);
            resolve();
          };
        }
      });
    } catch (error) {
      console.error('Error accessing camera:', error);
      setAttendanceStatus("❌ Error: Cannot access camera");
    }
  }

  // PERBAIKAN: Liveness Detection yang lebih sederhana dan reliable
  const startLivenessCheck = async (): Promise<boolean> => {
    if (!videoRef.current) return false;

    setIsLivenessCheck(true);
    setLivenessProgress(0);
    setLivenessStep("🔍 Memulai verifikasi...");
    faceHistory.current = [];

    // Timeout overall untuk liveness check (30 detik)
    const overallTimeout = new Promise<boolean>((resolve) => {
      livenessTimeoutRef.current = setTimeout(() => {
        setAttendanceStatus("❌ Verifikasi terlalu lama, coba lagi");
        setIsLivenessCheck(false);
        resolve(false);
      }, 30000);
    });

    try {
      // Step 1: Deteksi wajah awal
      setLivenessProgress(20);
      setLivenessStep("👁️ Tatap lurus ke kamera");

      const initialFace = await Promise.race([
        getStableFaceDetection(5000),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 6000))
      ]);

      if (!initialFace) {
        setAttendanceStatus("❌ Wajah tidak terdeteksi");
        if (livenessTimeoutRef.current) clearTimeout(livenessTimeoutRef.current);
        setIsLivenessCheck(false);
        return false;
      }

      // Step 2: Minta melihat ke kiri
      setLivenessProgress(40);
      setLivenessStep("⬅️ Lihat ke kiri");

      const leftFace = await Promise.race([
        waitForHeadMovement('left', 6000),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 7000))
      ]);

      if (!leftFace) {
        setAttendanceStatus("❌ Gerakan ke kiri tidak terdeteksi");
        if (livenessTimeoutRef.current) clearTimeout(livenessTimeoutRef.current);
        setIsLivenessCheck(false);
        return false;
      }

      // Step 3: Minta melihat ke kanan
      setLivenessProgress(60);
      setLivenessStep("➡️ Lihat ke kanan");

      const rightFace = await Promise.race([
        waitForHeadMovement('right', 6000),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 7000))
      ]);

      if (!rightFace) {
        setAttendanceStatus("❌ Gerakan ke kanan tidak terdeteksi");
        if (livenessTimeoutRef.current) clearTimeout(livenessTimeoutRef.current);
        setIsLivenessCheck(false);
        return false;
      }

      // Step 4: Kembali ke tengah
      setLivenessProgress(80);
      setLivenessStep("🎯 Kembali ke tengah");

      const centerFace = await Promise.race([
        waitForHeadMovement('center', 5000),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 6000))
      ]);

      if (!centerFace) {
        setAttendanceStatus("❌ Gagal kembali ke posisi tengah");
        if (livenessTimeoutRef.current) clearTimeout(livenessTimeoutRef.current);
        setIsLivenessCheck(false);
        return false;
      }

      setLivenessProgress(100);
      setLivenessStep("✅ Verifikasi berhasil!");

      await new Promise(resolve => setTimeout(resolve, 1000));

      if (livenessTimeoutRef.current) clearTimeout(livenessTimeoutRef.current);
      setIsLivenessCheck(false);
      return true;

    } catch (error) {
      console.error('Liveness check error:', error);
      if (livenessTimeoutRef.current) clearTimeout(livenessTimeoutRef.current);
      setIsLivenessCheck(false);
      return false;
    }
  }

  // Deteksi wajah yang stabil - lebih sederhana
  const getStableFaceDetection = async (duration: number): Promise<any> => {
    return new Promise((resolve) => {
      const startTime = Date.now();
      let lastDetection: any = null;
      let detectionCount = 0;

      const interval = setInterval(async () => {
        if (Date.now() - startTime > duration) {
          clearInterval(interval);
          resolve(detectionCount >= 3 ? lastDetection : null);
          return;
        }

        try {
          const detection = await faceapi
            .detectSingleFace(videoRef.current!, new faceapi.TinyFaceDetectorOptions())
            .withFaceLandmarks();

          if (detection) {
            lastDetection = detection;
            detectionCount++;
          }
        } catch (error) {
          console.error('Face detection error:', error);
        }
      }, 300);
    });
  }

  // Tunggu gerakan kepala - lebih sederhana
  const waitForHeadMovement = (direction: 'left' | 'right' | 'center', timeout: number): Promise<any> => {
    return new Promise((resolve) => {
      const startTime = Date.now();
      let detected = false;

      const interval = setInterval(async () => {
        if (Date.now() - startTime > timeout) {
          clearInterval(interval);
          resolve(null);
          return;
        }

        try {
          const detection = await faceapi
            .detectSingleFace(videoRef.current!, new faceapi.TinyFaceDetectorOptions())
            .withFaceLandmarks();

          if (detection && !detected) {
            const movement = analyzeHeadPose(detection.landmarks);

            if (direction === 'left' && movement.yaw < -15) {
              detected = true;
              clearInterval(interval);
              resolve(detection);
            } else if (direction === 'right' && movement.yaw > 15) {
              detected = true;
              clearInterval(interval);
              resolve(detection);
            } else if (direction === 'center' && Math.abs(movement.yaw) < 10) {
              detected = true;
              clearInterval(interval);
              resolve(detection);
            }
          }
        } catch (error) {
          console.error('Head movement error:', error);
        }
      }, 300);
    });
  }

  // Analisis pose kepala yang sederhana
  const analyzeHeadPose = (landmarks: faceapi.FaceLandmarks68) => {
    const points = landmarks.positions;

    const leftEye = points[36];
    const rightEye = points[45];
    const noseTip = points[30];

    const eyeDistance = Math.abs(rightEye.x - leftEye.x);
    const leftNoseDistance = Math.abs(noseTip.x - leftEye.x);
    const rightNoseDistance = Math.abs(noseTip.x - rightEye.x);

    const yaw = ((leftNoseDistance - rightNoseDistance) / eyeDistance) * 100;

    return { yaw };
  }

  const detectFaces = async () => {
    if (!videoRef.current || !canvasRef.current) return;

    const video = videoRef.current;
    const canvas = canvasRef.current;

    canvas.width = video.width;
    canvas.height = video.height;

    const displaySize = { width: video.width, height: video.height };
    faceapi.matchDimensions(canvas, displaySize);

    const detectionInterval = setInterval(async () => {
      if (!videoRef.current || videoRef.current.paused || videoRef.current.ended) {
        clearInterval(detectionInterval);
        return;
      }

      try {
        const detections = await faceapi
          .detectAllFaces(videoRef.current, new faceapi.TinyFaceDetectorOptions())
          .withFaceLandmarks()
          .withFaceDescriptors();

        const resizedDetections = faceapi.resizeResults(detections, displaySize);

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
        }

        faceapi.draw.drawDetections(canvas, resizedDetections);
        faceapi.draw.drawFaceLandmarks(canvas, resizedDetections);

        // Tambahkan teks status liveness check
        if (isLivenessCheck && ctx) {
          ctx.font = 'bold 20px Arial';
          ctx.fillStyle = '#f59e0b';
          ctx.textAlign = 'center';
          ctx.fillText(livenessStep, canvas.width / 2, 40);

          ctx.fillStyle = 'rgba(245, 158, 11, 0.3)';
          ctx.fillRect(50, 50, canvas.width - 100, 20);
          ctx.fillStyle = '#f59e0b';
          ctx.fillRect(50, 50, (canvas.width - 100) * (livenessProgress / 100), 20);
        }

        if (detections.length > 0 && registeredFaces.size > 0 && !isLivenessCheck) {
          checkFaceRecognition(detections);
        } else if (detections.length > 0 && !isLivenessCheck) {
          setAttendanceStatus(`${detections.length} wajah terdeteksi - Silakan daftarkan wajah`);
          setSimilarityPercent(0);
        }

      } catch (error) {
        console.error('Error during face detection:', error);
      }
    }, 100);
  }

  const distanceToSimilarity = (distance: number): number => {
    const threshold = 0.6;
    if (distance >= threshold) return 0;
    return Math.max(0, Math.round((1 - (distance / threshold)) * 100));
  }

  const getSimilarityColor = (percent: number): string => {
    if (percent >= 80) return '#22c55e';
    if (percent >= 60) return '#eab308';
    if (percent >= 40) return '#f97316';
    return '#ef4444';
  }

  const getSimilarityLevel = (percent: number): string => {
    if (percent >= 90) return 'Sangat Tinggi';
    if (percent >= 80) return 'Tinggi';
    if (percent >= 70) return 'Cukup Tinggi';
    if (percent >= 60) return 'Sedang';
    if (percent >= 50) return 'Rendah';
    return 'Sangat Rendah';
  }

  const getRegisteredEmployeesCount = () => {
    return registeredFaces.size;
  }

  const checkFaceRecognition = (detections: any[]) => {
    let bestMatch = null;
    let bestDistance = Infinity;
    let bestSimilarity = 0;

    detections.forEach(detection => {
      for (let [employeeId, registeredDescriptor] of registeredFaces) {
        const distance = faceapi.euclideanDistance(
          detection.descriptor,
          registeredDescriptor
        );

        const similarity = distanceToSimilarity(distance);

        if (distance < bestDistance) {
          bestDistance = distance;
          bestMatch = employeeId;
          bestSimilarity = similarity;
        }
      }
    });

    const threshold = 0.6;
    if (bestDistance < threshold) {
      setAttendanceStatus(`✅ Karyawan ${bestMatch} dikenali!`);
      setSimilarityPercent(bestSimilarity);
    } else {
      setAttendanceStatus("❌ Wajah terdeteksi tetapi tidak dikenali");
      setSimilarityPercent(bestSimilarity);
    }
  }

  // PERBAIKAN: Register Employee yang lebih reliable
  const registerEmployee = async () => {
    if (!employeeId.trim()) {
      setAttendanceStatus("❌ Masukkan ID karyawan");
      return;
    }

    if (!videoRef.current) {
      setAttendanceStatus("❌ Kamera tidak tersedia");
      return;
    }

    // Cek apakah ID sudah terdaftar
    if (registeredFaces.has(employeeId)) {
      setAttendanceStatus("❌ ID karyawan sudah terdaftar");
      return;
    }

    try {
      setAttendanceStatus("🔄 Memulai verifikasi keaslian wajah...");

      const livenessPassed = await startLivenessCheck();

      if (!livenessPassed) {
        // Pesan error sudah di-set di startLivenessCheck
        return;
      }

      // Langsung ambil foto untuk pendaftaran setelah liveness berhasil
      setAttendanceStatus("🔄 Mengambil data wajah...");

      const detection = await faceapi
        .detectSingleFace(videoRef.current, new faceapi.TinyFaceDetectorOptions())
        .withFaceLandmarks()
        .withFaceDescriptor();

      if (detection) {
        // PERBAIKAN: Update state dengan cara yang benar
        const newMap = new Map(registeredFaces);
        newMap.set(employeeId, detection.descriptor);
        setRegisteredFaces(newMap);

        setAttendanceStatus(`✅ Karyawan ${employeeId} berhasil didaftarkan!`);
        setEmployeeId("");
        setSimilarityPercent(0);

        console.log('Registered employees:', Array.from(newMap.keys()));
      } else {
        setAttendanceStatus("❌ Gagal mengambil data wajah, coba lagi");
      }

    } catch (error) {
      console.error('Error during registration:', error);
      setAttendanceStatus("❌ Error selama pendaftaran");
    }
  }

  // Check Attendance
  const checkAttendance = async () => {
    if (!videoRef.current) {
      setAttendanceStatus("❌ Kamera tidak tersedia");
      return;
    }

    if (registeredFaces.size === 0) {
      setAttendanceStatus("❌ Tidak ada karyawan terdaftar");
      return;
    }

    try {
      setAttendanceStatus("🔄 Memulai verifikasi keaslian wajah...");

      const livenessPassed = await startLivenessCheck();

      if (!livenessPassed) {
        setSimilarityPercent(0);
        return null;
      }

      // Langsung cek wajah setelah liveness berhasil
      const detection = await faceapi
        .detectSingleFace(videoRef.current, new faceapi.TinyFaceDetectorOptions())
        .withFaceLandmarks()
        .withFaceDescriptor();

      if (!detection) {
        setAttendanceStatus("❌ Tidak ada wajah yang terdeteksi");
        setSimilarityPercent(0);
        return null;
      }

      let bestMatch = null;
      let minDistance = Infinity;
      let bestSimilarity = 0;

      for (let [employeeId, registeredDescriptor] of registeredFaces) {
        const distance = faceapi.euclideanDistance(
          detection.descriptor,
          registeredDescriptor
        );

        const similarity = distanceToSimilarity(distance);

        if (distance < minDistance) {
          minDistance = distance;
          bestMatch = employeeId;
          bestSimilarity = similarity;
        }
      }

      const threshold = 0.6;
      if (minDistance < threshold) {
        setAttendanceStatus(`✅ Absensi diterima untuk karyawan ${bestMatch}!`);
        setSimilarityPercent(bestSimilarity);
        return bestMatch;
      } else {
        setAttendanceStatus("❌ Wajah tidak dikenali");
        setSimilarityPercent(bestSimilarity);
        return null;
      }
    } catch (error) {
      console.error('Error during attendance check:', error);
      setAttendanceStatus("❌ Error selama pengecekan absensi");
      return null;
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 py-8 px-4">
      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <div className="text-center mb-12">
          <h1 className="text-4xl font-bold text-gray-800 mb-4">
            Sistem Absensi dengan Liveness Detection
          </h1>
          <p className="text-lg text-gray-600 max-w-2xl mx-auto">
            Verifikasi wajah 3D untuk keamanan absensi
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Left Column - Controls */}
          <div className="lg:col-span-1 space-y-6">
            {/* Status Cards */}
            <div className="bg-white rounded-2xl shadow-lg p-6">
              <h2 className="text-xl font-semibold text-gray-800 mb-4">Status Sistem</h2>
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-gray-600">Model AI:</span>
                  <span className={`px-3 py-1 rounded-full text-sm font-medium ${isModelsLoaded ? 'bg-green-100 text-green-800' : 'bg-yellow-100 text-yellow-800'}`}>
                    {isModelsLoaded ? '✅ Terload' : '⏳ Memuat...'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-gray-600">Liveness Check:</span>
                  <span className={`px-3 py-1 rounded-full text-sm font-medium ${isLivenessCheck ? 'bg-orange-100 text-orange-800' : 'bg-blue-100 text-blue-800'}`}>
                    {isLivenessCheck ? '🔄 Aktif' : '✅ Siap'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-gray-600">Kamera:</span>
                  <span className={`px-3 py-1 rounded-full text-sm font-medium ${isCameraStarted ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>
                    {isCameraStarted ? '✅ Aktif' : '❌ Nonaktif'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-gray-600">Karyawan Terdaftar:</span>
                  <span className="px-3 py-1 bg-blue-100 text-blue-800 rounded-full text-sm font-medium">
                    {getRegisteredEmployeesCount()} orang
                  </span>
                </div>
              </div>
            </div>

            {/* Liveness Check Display */}
            {isLivenessCheck && (
              <div className="bg-orange-50 border border-orange-200 rounded-2xl shadow-lg p-6">
                <h2 className="text-xl font-semibold text-orange-800 mb-4">Verifikasi Wajah</h2>

                {/* Progress Bar */}
                <div className="mb-4">
                  <div className="flex justify-between text-sm text-orange-700 mb-2">
                    <span>Progress</span>
                    <span>{livenessProgress}%</span>
                  </div>
                  <div className="w-full bg-orange-200 rounded-full h-3">
                    <div
                      className="bg-orange-500 h-3 rounded-full transition-all duration-500"
                      style={{ width: `${livenessProgress}%` }}
                    ></div>
                  </div>
                </div>

                {/* Current Step */}
                <div className="text-center p-4 bg-orange-100 rounded-xl">
                  <div className="text-3xl mb-3">👀</div>
                  <p className="text-orange-800 font-medium">{livenessStep}</p>
                </div>

                <div className="mt-4 text-sm text-orange-600">
                  <p>• Ikuti instruksi dengan jelas</p>
                  <p>• Setiap step timeout 6 detik</p>
                  <p>• Total waktu maksimal 30 detik</p>
                </div>
              </div>
            )}

            {/* Camera Control */}
            <div className="bg-white rounded-2xl shadow-lg p-6">
              <h2 className="text-xl font-semibold text-gray-800 mb-4">Kontrol Kamera</h2>
              <button
                onClick={startCamera}
                disabled={!isModelsLoaded || isCameraStarted}
                className={`w-full py-3 px-4 rounded-xl font-medium transition-all duration-200 ${!isModelsLoaded || isCameraStarted
                  ? 'bg-gray-300 text-gray-500 cursor-not-allowed'
                  : 'bg-blue-600 hover:bg-blue-700 text-white shadow-md hover:shadow-lg transform hover:-translate-y-0.5'
                  }`}
              >
                {isCameraStarted ? '📷 Kamera Aktif' : '🎥 Mulai Kamera'}
              </button>
            </div>

            {/* Employee Registration */}
            <div className="bg-white rounded-2xl shadow-lg p-6">
              <h2 className="text-xl font-semibold text-gray-800 mb-4">Registrasi Karyawan</h2>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    ID Karyawan
                  </label>
                  <input
                    type="text"
                    placeholder="Masukkan ID karyawan..."
                    value={employeeId}
                    onChange={(e) => setEmployeeId(e.target.value)}
                    className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-200"
                  />
                </div>
                <button
                  onClick={registerEmployee}
                  disabled={!isCameraStarted || isLivenessCheck}
                  className={`w-full py-3 px-4 rounded-xl font-medium transition-all duration-200 ${!isCameraStarted || isLivenessCheck
                    ? 'bg-gray-300 text-gray-500 cursor-not-allowed'
                    : 'bg-green-600 hover:bg-green-700 text-white shadow-md hover:shadow-lg transform hover:-translate-y-0.5'
                    }`}
                >
                  {isLivenessCheck ? (
                    <span className="flex items-center justify-center">
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                      Verifikasi...
                    </span>
                  ) : (
                    '📝 Daftarkan Wajah'
                  )}
                </button>
              </div>
            </div>

            {/* Attendance Check */}
            <div className="bg-white rounded-2xl shadow-lg p-6">
              <h2 className="text-xl font-semibold text-gray-800 mb-4">Cek Absensi</h2>
              <button
                onClick={checkAttendance}
                disabled={!isCameraStarted || isLivenessCheck || registeredFaces.size === 0}
                className={`w-full py-3 px-4 rounded-xl font-medium transition-all duration-200 ${!isCameraStarted || isLivenessCheck || registeredFaces.size === 0
                  ? 'bg-gray-300 text-gray-500 cursor-not-allowed'
                  : 'bg-orange-500 hover:bg-orange-600 text-white shadow-md hover:shadow-lg transform hover:-translate-y-0.5'
                  }`}
              >
                {isLivenessCheck ? (
                  <span className="flex items-center justify-center">
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                    Verifikasi...
                  </span>
                ) : (
                  '✅ Cek Absensi'
                )}
              </button>
            </div>
          </div>

          {/* Right Column - Camera & Results */}
          <div className="lg:col-span-2 space-y-6">
            {/* Camera Preview */}
            <div className="bg-white rounded-2xl shadow-lg p-6">
              <h2 className="text-xl font-semibold text-gray-800 mb-4">Preview Kamera</h2>
              <div className="relative rounded-xl overflow-hidden bg-gray-900">
                <video
                  ref={videoRef}
                  id="video"
                  width="640"
                  height="480"
                  autoPlay
                  muted
                  className="w-full h-auto max-w-full"
                />
                <canvas
                  ref={canvasRef}
                  className="absolute top-0 left-0 w-full h-full pointer-events-none"
                />

                {!isCameraStarted && (
                  <div className="absolute inset-0 bg-gray-900 bg-opacity-80 flex items-center justify-center">
                    <div className="text-center text-white">
                      <div className="text-6xl mb-4">📷</div>
                      <p className="text-xl font-medium">Kamera belum diaktifkan</p>
                      <p className="text-gray-300 mt-2">Klik "Mulai Kamera" untuk memulai</p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Results & Status */}
            <div className="bg-white rounded-2xl shadow-lg p-6">
              <h2 className="text-xl font-semibold text-gray-800 mb-4">Hasil Deteksi</h2>

              {/* Similarity Display */}
              {similarityPercent > 0 && (
                <div className="mb-6 p-4 bg-gradient-to-r from-blue-50 to-indigo-50 rounded-xl border border-blue-200">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-lg font-medium text-gray-800">Tingkat Kemiripan</span>
                    <span className={`px-3 py-1 rounded-full text-sm font-medium ${similarityPercent >= 80 ? 'bg-green-100 text-green-800' :
                      similarityPercent >= 60 ? 'bg-yellow-100 text-yellow-800' :
                        'bg-red-100 text-red-800'
                      }`}>
                      {getSimilarityLevel(similarityPercent)}
                    </span>
                  </div>
                  <div className="space-y-2">
                    <div className="flex justify-between text-sm text-gray-600">
                      <span>Persentase Kemiripan</span>
                      <span className="font-semibold">{similarityPercent}%</span>
                    </div>
                    <div className="w-full bg-gray-200 rounded-full h-3">
                      <div
                        className="h-3 rounded-full transition-all duration-500 ease-out"
                        style={{
                          width: `${similarityPercent}%`,
                          backgroundColor: getSimilarityColor(similarityPercent)
                        }}
                      ></div>
                    </div>
                  </div>
                </div>
              )}

              {/* Status Message */}
              <div className={`p-4 rounded-xl border ${attendanceStatus.includes('✅') || attendanceStatus.includes('berhasil')
                ? 'bg-green-50 border-green-200'
                : attendanceStatus.includes('❌') || attendanceStatus.includes('gagal')
                  ? 'bg-red-50 border-red-200'
                  : 'bg-blue-50 border-blue-200'
                }`}>
                <div className="flex items-start">
                  <div className={`text-2xl mr-3 ${attendanceStatus.includes('✅') || attendanceStatus.includes('berhasil')
                    ? 'text-green-600'
                    : attendanceStatus.includes('❌') || attendanceStatus.includes('gagal')
                      ? 'text-red-600'
                      : 'text-blue-600'
                    }`}>
                    {attendanceStatus.includes('✅') ? '✅' :
                      attendanceStatus.includes('❌') ? '❌' :
                        attendanceStatus.includes('🔄') ? '🔄' : 'ℹ️'}
                  </div>
                  <div>
                    <p className="font-medium text-gray-800">{attendanceStatus || "Menunggu aksi..."}</p>
                    {!attendanceStatus && (
                      <p className="text-sm text-gray-600 mt-1">Silakan mulai kamera dan daftarkan karyawan</p>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Registered Employees */}
            {registeredFaces.size > 0 && (
              <div className="bg-white rounded-2xl shadow-lg p-6">
                <h2 className="text-xl font-semibold text-gray-800 mb-4">Karyawan Terdaftar</h2>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                  {Array.from(registeredFaces.keys()).map((id) => (
                    <div key={id} className="bg-green-50 border border-green-200 rounded-xl p-3 text-center">
                      <div className="text-green-600 text-lg mb-1">👤</div>
                      <span className="font-medium text-green-800">{id}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer Info */}
        <div className="mt-12 text-center text-gray-500 text-sm">
          <p>✅ Sistem liveness detection aktif - Wajah asli diperlukan untuk verifikasi</p>
          <p className="mt-1">Ikuti instruksi gerakan kepala dengan jelas</p>
        </div>
      </div>
    </div>
  )
}

export default App