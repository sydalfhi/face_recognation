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

  const [registeredFaces, setRegisteredFaces] = useState<Map<string, Float32Array>>(new Map());
  const livenessTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    loadModels();
    return () => {
      if (livenessTimeoutRef.current) clearTimeout(livenessTimeoutRef.current);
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
      setIsModelsLoaded(true);
      console.log('✅ Models loaded successfully');
    } catch (error) {
      console.error('Error loading models:', error);
    }
  }

  const startCamera = async () => {
    try {
      if (!videoRef.current) return;

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480, facingMode: "user" }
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
      setAttendanceStatus("❌ Gagal mengakses kamera");
    }
  }

  const startLivenessCheck = async (): Promise<boolean> => {
    if (!videoRef.current) {
      setAttendanceStatus("❌ Kamera tidak tersedia");
      return false;
    }

    setIsLivenessCheck(true);
    setLivenessProgress(0);
    setLivenessStep("🔍 Memulai verifikasi...");

    if (livenessTimeoutRef.current) clearTimeout(livenessTimeoutRef.current);

    // Timeout overall 20 detik
    livenessTimeoutRef.current = setTimeout(() => {
      setAttendanceStatus("❌ Timeout: Verifikasi terlalu lama");
      setIsLivenessCheck(false);
    }, 20000);

    try {
      // Step 1: Deteksi wajah
      setLivenessProgress(25);
      setLivenessStep("👁️ Tatap lurus ke kamera");

      const faceDetected = await detectFaceWithTimeout(4000);
      if (!faceDetected) {
        setAttendanceStatus("❌ Wajah tidak terdeteksi");
        if (livenessTimeoutRef.current) clearTimeout(livenessTimeoutRef.current);
        setIsLivenessCheck(false);
        return false;
      }

      // Step 2: Lihat kiri
      setLivenessProgress(50);
      setLivenessStep("⬅️ Lihat ke kiri");
      const leftDetected = await detectHeadMovementWithTimeout('left', 4000);
      if (!leftDetected) {
        setAttendanceStatus("❌ Gerakan kiri tidak terdeteksi");
        if (livenessTimeoutRef.current) clearTimeout(livenessTimeoutRef.current);
        setIsLivenessCheck(false);
        return false;
      }

      // Step 3: Lihat kanan
      setLivenessProgress(75);
      setLivenessStep("➡️ Lihat ke kanan");
      const rightDetected = await detectHeadMovementWithTimeout('right', 4000);
      if (!rightDetected) {
        setAttendanceStatus("❌ Gerakan kanan tidak terdeteksi");
        if (livenessTimeoutRef.current) clearTimeout(livenessTimeoutRef.current);
        setIsLivenessCheck(false);
        return false;
      }

      // Step 4: Kembali tengah
      setLivenessProgress(90);
      setLivenessStep("🎯 Kembali ke tengah");
      const centerDetected = await detectHeadMovementWithTimeout('center', 3000);
      if (!centerDetected) {
        setAttendanceStatus("❌ Gagal kembali ke tengah");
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
      console.error('Liveness error:', error);
      if (livenessTimeoutRef.current) clearTimeout(livenessTimeoutRef.current);
      setIsLivenessCheck(false);
      return false;
    }
  }

  const detectFaceWithTimeout = async (timeout: number): Promise<boolean> => {
    return new Promise((resolve) => {
      const startTime = Date.now();
      const check = async () => {
        if (Date.now() - startTime > timeout) {
          resolve(false);
          return;
        }
        try {
          const detection = await faceapi.detectSingleFace(videoRef.current!, new faceapi.TinyFaceDetectorOptions());
          if (detection) {
            resolve(true);
            return;
          }
          setTimeout(check, 300);
        } catch {
          setTimeout(check, 300);
        }
      };
      check();
    });
  }

  const detectHeadMovementWithTimeout = async (direction: 'left' | 'right' | 'center', timeout: number): Promise<boolean> => {
    return new Promise((resolve) => {
      const startTime = Date.now();
      const check = async () => {
        if (Date.now() - startTime > timeout) {
          resolve(false);
          return;
        }
        try {
          const detection = await faceapi
            .detectSingleFace(videoRef.current!, new faceapi.TinyFaceDetectorOptions())
            .withFaceLandmarks();

          if (detection) {
            const movement = analyzeHeadPose(detection.landmarks);
            if (
              (direction === 'left' && movement.yaw < -10) ||
              (direction === 'right' && movement.yaw > 10) ||
              (direction === 'center' && Math.abs(movement.yaw) < 8)
            ) {
              resolve(true);
              return;
            }
          }
          setTimeout(check, 300);
        } catch {
          setTimeout(check, 300);
        }
      };
      check();
    });
  }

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

    const interval = setInterval(async () => {
      if (!videoRef.current || videoRef.current.paused) {
        clearInterval(interval);
        return;
      }

      try {
        const detections = await faceapi
          .detectAllFaces(videoRef.current, new faceapi.TinyFaceDetectorOptions())
          .withFaceLandmarks()
          .withFaceDescriptors();

        const resized = faceapi.resizeResults(detections, displaySize);
        const ctx = canvas.getContext('2d');
        if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);

        faceapi.draw.drawDetections(canvas, resized);
        faceapi.draw.drawFaceLandmarks(canvas, resized);

        if (detections.length > 0 && registeredFaces.size > 0 && !isLivenessCheck) {
          checkFaceRecognition(detections);
        }
      } catch (error) {
        console.error('Detection error:', error);
      }
    }, 100);
  }

  const distanceToSimilarity = (distance: number): number => {
    const threshold = 0.6;
    if (distance >= threshold) return 0;
    return Math.max(0, Math.round((1 - (distance / threshold)) * 100));
  }

  const checkFaceRecognition = (detections: any[]) => {
    let bestMatch = null;
    let bestDistance = Infinity;
    let bestSimilarity = 0;

    detections.forEach(detection => {
      for (let [employeeId, registeredDescriptor] of registeredFaces) {
        const distance = faceapi.euclideanDistance(detection.descriptor, registeredDescriptor);
        const similarity = distanceToSimilarity(distance);

        if (distance < bestDistance) {
          bestDistance = distance;
          bestMatch = employeeId;
          bestSimilarity = similarity;
        }
      }
    });

    setSimilarityPercent(bestSimilarity);

    if (bestDistance < 0.6) {
      setAttendanceStatus(`✅ ${bestMatch} dikenali`);
    } else {
      setAttendanceStatus("❌ Wajah tidak dikenali");
    }
  }

  // PERBAIKAN: Register Employee yang lebih robust
  const registerEmployee = async () => {
    console.log("🔄 Memulai proses pendaftaran...");

    if (!employeeId.trim()) {
      setAttendanceStatus("❌ Masukkan ID karyawan");
      return;
    }

    if (!videoRef.current) {
      setAttendanceStatus("❌ Kamera tidak aktif");
      return;
    }

    if (registeredFaces.has(employeeId)) {
      setAttendanceStatus("❌ ID sudah terdaftar");
      return;
    }

    try {
      // Step 1: Lakukan liveness check
      console.log("🔍 Memulai liveness check...");
      const livenessPassed = await startLivenessCheck();

      if (!livenessPassed) {
        console.log("❌ Liveness check gagal");
        return;
      }

      console.log("✅ Liveness check berhasil, mengambil data wajah...");

      // Step 2: Ambil data wajah setelah liveness berhasil
      // Tunggu sebentar agar wajah stabil
      await new Promise(resolve => setTimeout(resolve, 1000));

      const detection = await faceapi
        .detectSingleFace(videoRef.current, new faceapi.TinyFaceDetectorOptions())
        .withFaceLandmarks()
        .withFaceDescriptor();

      if (detection) {
        console.log("✅ Wajah terdeteksi, menyimpan data...");

        // PERBAIKAN: Simpan data dengan benar
        const newMap = new Map(registeredFaces);
        newMap.set(employeeId, detection.descriptor);
        setRegisteredFaces(newMap);

        setAttendanceStatus(`✅ ${employeeId} berhasil didaftarkan!`);
        setEmployeeId("");
        setSimilarityPercent(0);

        console.log('📊 Pendaftaran berhasil. Total karyawan:', newMap.size);
        console.log('👥 Karyawan terdaftar:', Array.from(newMap.keys()));
      } else {
        console.log("❌ Gagal mengambil data wajah");
        setAttendanceStatus("❌ Gagal mengambil data wajah. Coba lagi.");
      }

    } catch (error) {
      console.error('❌ Error selama pendaftaran:', error);
      setAttendanceStatus("❌ Error selama pendaftaran");
    }
  }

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
      // Lakukan liveness check terlebih dahulu
      const livenessPassed = await startLivenessCheck();

      if (!livenessPassed) {
        setSimilarityPercent(0);
        return null;
      }

      // Cek wajah setelah liveness berhasil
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
        const distance = faceapi.euclideanDistance(detection.descriptor, registeredDescriptor);
        const similarity = distanceToSimilarity(distance);

        if (distance < minDistance) {
          minDistance = distance;
          bestMatch = employeeId;
          bestSimilarity = similarity;
        }
      }

      setSimilarityPercent(bestSimilarity);

      if (minDistance < 0.6) {
        setAttendanceStatus(`✅ Absensi ${bestMatch} diterima!`);
        return bestMatch;
      } else {
        setAttendanceStatus("❌ Wajah tidak dikenali");
        return null;
      }
    } catch (error) {
      console.error('Error during attendance check:', error);
      setAttendanceStatus("❌ Error selama pengecekan absensi");
      return null;
    }
  }

  const getRegisteredCount = () => registeredFaces.size;

  return (
    <div className="min-h-screen bg-gray-50 p-4">
      <div className="max-w-md mx-auto">
        {/* Header */}
        <div className="text-center mb-6">
          <h1 className="text-2xl font-bold text-gray-800 mb-2">Face Attendance</h1>
          <p className="text-gray-600">Sistem absensi dengan verifikasi wajah</p>
        </div>

        {/* Camera Section */}
        <div className="bg-white rounded-2xl shadow-sm p-4 mb-4">
          <div className="relative bg-black rounded-xl overflow-hidden">
            <video
              ref={videoRef}
              className="w-full h-auto"
              autoPlay
              muted
            />
            <canvas
              ref={canvasRef}
              className="absolute top-0 left-0 w-full h-full"
            />

            {/* Indikator Liveness */}
            {isLivenessCheck && (
              <div className="absolute top-4 left-0 right-0 text-center">
                <div className="inline-block bg-black bg-opacity-70 text-white px-4 py-2 rounded-full">
                  <div className="flex items-center justify-center space-x-2">
                    <span className="text-sm font-medium">{livenessStep}</span>
                    <div className="w-16 bg-gray-600 rounded-full h-1">
                      <div
                        className="bg-green-400 h-1 rounded-full transition-all duration-300"
                        style={{ width: `${livenessProgress}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {!isCameraStarted && (
              <div className="absolute inset-0 bg-gray-900 bg-opacity-80 flex items-center justify-center">
                <div className="text-center text-white">
                  <div className="text-4xl mb-3">📷</div>
                  <p className="font-medium">Kamera belum aktif</p>
                </div>
              </div>
            )}
          </div>

          {/* Camera Control */}
          <button
            onClick={startCamera}
            disabled={!isModelsLoaded || isCameraStarted}
            className={`w-full mt-4 py-3 rounded-xl font-medium ${!isModelsLoaded || isCameraStarted
                ? 'bg-gray-300 text-gray-500'
                : 'bg-blue-600 text-white'
              }`}
          >
            {isCameraStarted ? '📷 Kamera Aktif' : '🎥 Mulai Kamera'}
          </button>
        </div>

        {/* Status Cards */}
        <div className="grid grid-cols-2 gap-3 mb-4">
          <div className="bg-white rounded-xl p-3 text-center shadow-sm">
            <div className="text-2xl mb-1">👥</div>
            <div className="text-sm text-gray-600">Terdaftar</div>
            <div className="font-bold text-gray-800">{getRegisteredCount()}</div>
          </div>
          <div className="bg-white rounded-xl p-3 text-center shadow-sm">
            <div className="text-2xl mb-1">🛡️</div>
            <div className="text-sm text-gray-600">Anti-Spoof</div>
            <div className={`font-bold ${isLivenessCheck ? 'text-orange-500' : 'text-green-500'}`}>
              {isLivenessCheck ? 'Aktif' : 'Siap'}
            </div>
          </div>
        </div>

        {/* Registration */}
        <div className="bg-white rounded-2xl p-4 mb-4 shadow-sm">
          <h3 className="font-semibold text-gray-800 mb-3">Daftar Karyawan</h3>
          <input
            type="text"
            placeholder="ID Karyawan"
            value={employeeId}
            onChange={(e) => setEmployeeId(e.target.value)}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg mb-3"
          />
          <button
            onClick={registerEmployee}
            disabled={!isCameraStarted || isLivenessCheck}
            className={`w-full py-3 rounded-xl font-medium ${!isCameraStarted || isLivenessCheck
                ? 'bg-gray-300 text-gray-500'
                : 'bg-green-600 text-white'
              }`}
          >
            {isLivenessCheck ? (
              <span className="flex items-center justify-center">
                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />
                Verifikasi...
              </span>
            ) : (
              '📝 Daftarkan Wajah'
            )}
          </button>
        </div>

        {/* Attendance */}
        <div className="bg-white rounded-2xl p-4 mb-4 shadow-sm">
          <h3 className="font-semibold text-gray-800 mb-3">Absensi</h3>
          <button
            onClick={checkAttendance}
            disabled={!isCameraStarted || isLivenessCheck || registeredFaces.size === 0}
            className={`w-full py-3 rounded-xl font-medium ${!isCameraStarted || isLivenessCheck || registeredFaces.size === 0
                ? 'bg-gray-300 text-gray-500'
                : 'bg-orange-500 text-white'
              }`}
          >
            {isLivenessCheck ? (
              <span className="flex items-center justify-center">
                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />
                Verifikasi...
              </span>
            ) : (
              '✅ Cek Absensi'
            )}
          </button>
        </div>

        {/* Results */}
        <div className="bg-white rounded-2xl p-4 shadow-sm">
          <h3 className="font-semibold text-gray-800 mb-3">Hasil</h3>

          {similarityPercent > 0 && (
            <div className="mb-4">
              <div className="flex justify-between text-sm text-gray-600 mb-2">
                <span>Tingkat Kemiripan</span>
                <span className="font-semibold">{similarityPercent}%</span>
              </div>
              <div className="w-full bg-gray-200 rounded-full h-2">
                <div
                  className={`h-2 rounded-full transition-all duration-500 ${similarityPercent >= 80 ? 'bg-green-500' :
                      similarityPercent >= 60 ? 'bg-yellow-500' : 'bg-red-500'
                    }`}
                  style={{ width: `${similarityPercent}%` }}
                />
              </div>
            </div>
          )}

          <div className={`p-3 rounded-lg ${attendanceStatus.includes('✅') ? 'bg-green-50 border border-green-200' :
              attendanceStatus.includes('❌') ? 'bg-red-50 border border-red-200' :
                'bg-blue-50 border border-blue-200'
            }`}>
            <div className="flex items-center">
              <span className="text-xl mr-2">
                {attendanceStatus.includes('✅') ? '✅' :
                  attendanceStatus.includes('❌') ? '❌' : 'ℹ️'}
              </span>
              <span className="text-gray-800">{attendanceStatus || "Menunggu..."}</span>
            </div>
          </div>

          {registeredFaces.size > 0 && (
            <div className="mt-4">
              <div className="text-sm text-gray-600 mb-2">Karyawan Terdaftar:</div>
              <div className="flex flex-wrap gap-2">
                {Array.from(registeredFaces.keys()).map((id) => (
                  <div key={id} className="bg-green-100 text-green-800 px-2 py-1 rounded text-sm">
                    {id}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="text-center text-gray-500 text-xs mt-6">
          <p>Pastikan wajah terlihat jelas dan ikuti instruksi verifikasi</p>
        </div>
      </div>
    </div>
  )
}

export default App